(() => {
  'use strict';
  const chunkSize = 640 * 1024;
  // Leave room for base64 and the request envelope within Firestore's commit limit.
  const maxCommitBytes = 6 * 1024 * 1024;
  const segmentSize = 9 * chunkSize;
  // Firestore receives gzip chunks. The raw limit bounds browser memory use.
  const maxBytes = 128 * 1024 * 1024;
  const maxPackedBytes = maxBytes;
  const versionPattern = /^SKOS_V_\d{17}_[a-f0-9]{8}$/;
  const segmentPattern = /^SKOS_V_000\d{14}_[a-f0-9]{8}$/;
  const manifestFormat = 'skos-gzip-segments-v1';
  const required = ['orgs', 'skus', 'reports', 'itemSales', 'dds'];
  const isPublishedVersion = title => versionPattern.test(title) && !segmentPattern.test(title);

  function validate(value) {
    if (value?.schema !== 1 || !required.every(key => Array.isArray(value.data?.[key]))) {
      throw new Error('Неверный формат базы SKOS.');
    }
    return value;
  }

  async function gzipBytes(source, decompress = false) {
    const Stream = decompress ? globalThis.DecompressionStream : globalThis.CompressionStream;
    if (typeof Stream === 'function' && typeof source.stream === 'function') {
      try {
        const stream = source.stream().pipeThrough(new Stream('gzip'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      } catch {
        // Some embedded browsers expose the API with incomplete gzip support.
      }
    }
    const {gzipSync, gunzipSync} = await import('./vendor/fflate-0.8.2.mjs');
    const bytes = new Uint8Array(await new Response(source).arrayBuffer());
    return decompress ? gunzipSync(bytes) : gzipSync(bytes);
  }

  const snapshotBlob = value => new Blob([JSON.stringify(validate(value))]);
  window.measureSkosCloudSnapshot = async value => {
    const source = snapshotBlob(value);
    const packed = await gzipBytes(source);
    const multipart = packed.length > maxCommitBytes;
    const chunks = Math.ceil(packed.length / chunkSize) + Number(multipart);
    return {raw:source.size,packed:packed.length,chunks,maxBytes,maxPackedBytes,multipart};
  };

  async function compress(value) {
    const source = snapshotBlob(value);
    if (source.size > maxBytes) {
      throw Object.assign(new Error('Черновик больше 128 МиБ до сжатия.'), {status:413});
    }
    return gzipBytes(source);
  }

  async function expand(source) {
    const raw = await gzipBytes(source, true);
    return new Response(raw).json();
  }

  async function hashBytes(bytes) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function segmentTitle(hash) {
    // Reserve a prefix outside real dates, using the existing immutable version rules.
    return 'SKOS_V_000' + parseInt(hash.slice(0, 10), 16).toString().padStart(14, '0') + '_' + hash.slice(10, 18);
  }

  function validManifest(value) {
    return value?.format === manifestFormat && Number.isInteger(value.bytes) &&
      value.bytes > maxCommitBytes && value.bytes <= maxPackedBytes &&
      Array.isArray(value.hashes) && value.hashes.length === Math.ceil(value.bytes / segmentSize) &&
      value.hashes.every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash));
  }

  window.makeSkosFirestore = function (sdk, db, config, currentUid) {
    const pointer = sdk.doc(db, 'skosCloud', 'latest');
    const versions = sdk.collection(db, 'skosVersions');
    const backupPoints = sdk.collection(db, 'skosBackupPoints');
    const versionRef = title => sdk.doc(versions, title);
    const parts = title => sdk.collection(versionRef(title), 'chunks');
    const dateString = date => date?.toDate().toISOString();

    async function latest() {
      const result = await sdk.getDocFromServer(pointer);
      if (!result.exists()) return null;
      const {title, date} = result.data();
      return {id:title, title, date:dateString(date)};
    }

    async function readPacked(title, chunks) {
      if (!Number.isInteger(chunks) || chunks < 1 || chunks > 13) throw new Error('Версия неполная.');
      const result = await sdk.getDocsFromServer(parts(title));
      const byId = new Map(result.docs.map(doc => [doc.id, doc.data().bytes]));
      const blocks = Array.from({length:chunks}, (_, i) => byId.get(String(i).padStart(2, '0'))?.toUint8Array());
      if (blocks.some(block => !block) || result.size !== chunks) throw new Error('Версия неполная.');
      return new Blob(blocks);
    }

    async function readSegment(hash, length) {
      const title = segmentTitle(hash);
      const packed = await readPacked(title, Math.ceil(length / chunkSize));
      if (packed.size !== length || await hashBytes(await packed.arrayBuffer()) !== hash) {
        throw new Error('Часть облачной версии повреждена.');
      }
      return packed;
    }

    function writePacked(transaction, title, packed) {
      const chunks = Math.ceil(packed.length / chunkSize);
      transaction.set(versionRef(title), {date:sdk.serverTimestamp(),chunks});
      for (let i = 0; i < chunks; i++) {
        const bytes = sdk.Bytes.fromUint8Array(packed.subarray(i * chunkSize, (i + 1) * chunkSize));
        transaction.set(sdk.doc(parts(title), String(i).padStart(2, '0')), {bytes});
      }
    }

    async function stageSnapshot(packed) {
      const hashes = [];
      for (let start = 0; start < packed.length; start += segmentSize) {
        const segment = packed.subarray(start, start + segmentSize);
        const hash = await hashBytes(segment);
        const title = segmentTitle(hash);
        const created = await sdk.runTransaction(db, async transaction => {
          if ((await transaction.get(versionRef(title))).exists()) return false;
          writePacked(transaction, title, segment);
          return true;
        });
        if (!created) await readSegment(hash, segment.length);
        hashes.push(hash);
      }
      return gzipBytes(new Blob([JSON.stringify({format:manifestFormat,bytes:packed.length,hashes})]));
    }

    return {
      async session() {
        const uid = currentUid();
        const role = uid === config.ownerUid ? 'owner' : uid === config.viewerUid ? 'viewer' : null;
        if (!role) throw Object.assign(new Error('Нет доступа к SKOS.'), {status:403});
        return {role};
      },
      latest,
      watchLatest(onChange) {
        return sdk.onSnapshot(pointer, {includeMetadataChanges:true}, snapshot => {
          if (!snapshot.metadata.fromCache) onChange(snapshot.exists() ? snapshot.data().title : '');
        }, () => {});
      },
      async history() {
        const result = await sdk.getDocsFromServer(sdk.query(versions, sdk.orderBy('date', 'desc')));
        return result.docs.map(doc => doc.id).filter(isPublishedVersion);
      },
      async points() {
        if (currentUid() !== config.ownerUid) throw Object.assign(new Error('Только владелец.'), {status:403});
        const result = await sdk.getDocsFromServer(sdk.query(backupPoints, sdk.orderBy('date','desc'), sdk.limit(500)));
        return result.docs.map(doc => {
          const {date,kind,period,title} = doc.data();
          return {id:doc.id,date:dateString(date),kind,period,title};
        });
      },
      async checkpoint(kind, period, title) {
        if (currentUid() !== config.ownerUid) throw Object.assign(new Error('Только владелец.'), {status:403});
        const patterns = {daily:/^\d{4}-\d{2}-\d{2}$/,weekly:/^\d{4}-\d{2}-\d{2}$/,
          monthly:/^\d{4}-\d{2}$/,manual:/^\d{17}-[a-f0-9]{8}$/,
          pre_update:/^\d{17}-[a-f0-9]{8}$/,pre_restore:/^\d{17}-[a-f0-9]{8}$/};
        if (!Object.hasOwn(patterns,kind) || !patterns[kind].test(period) || !isPublishedVersion(title)) {
          throw new Error('Неверные данные резервной точки.');
        }
        const ref = sdk.doc(backupPoints,kind+'_'+period);
        return sdk.runTransaction(db,async transaction => {
          const saved = await transaction.get(ref);
          if (saved.exists()) {
            const previous = saved.data();
            return {date:dateString(previous.date),title:previous.title};
          }
          const current = await transaction.get(pointer);
          if (!current.exists() || current.data().title!==title) {
            throw Object.assign(new Error('Текущая версия облака изменилась.'),{status:409});
          }
          transaction.set(ref,{kind,period,title,date:sdk.serverTimestamp()});
          return {date:new Date().toISOString(),title};
        });
      },
      async version(title) {
        if (!isPublishedVersion(title)) throw new Error('Неверная версия.');
        const metadata = await sdk.getDocFromServer(versionRef(title));
        if (!metadata.exists()) throw new Error('Версия отсутствует.');
        const {date, chunks} = metadata.data();
        let snapshot = await expand(await readPacked(title, chunks));
        if (snapshot?.format === manifestFormat) {
          if (!validManifest(snapshot)) throw new Error('Версия неполная.');
          const {bytes,hashes} = snapshot;
          const segments = await Promise.all(hashes.map((hash, i) =>
            readSegment(hash, Math.min(segmentSize, bytes - i * segmentSize))));
          snapshot = await expand(new Blob(segments));
        }
        return {id:title,title,date:dateString(date),snapshot:validate(snapshot)};
      },
      async publish(value, expectedVersion) {
        if (currentUid() !== config.ownerUid) throw Object.assign(new Error('Только чтение.'), {status:403});
        const packed = await compress(value);
        if (packed.length > maxPackedBytes) {
          throw Object.assign(new Error('Черновик больше 128 МиБ после сжатия.'), {status:413});
        }
        const versionBytes = packed.length > maxCommitBytes ? await stageSnapshot(packed) : packed;
        const date = new Date().toISOString();
        const title = 'SKOS_V_' + date.replace(/\D/g, '') + '_' + crypto.randomUUID().slice(0, 8);
        await sdk.runTransaction(db, async transaction => {
          const current = await transaction.get(pointer);
          const latestTitle = current.exists() ? current.data().title : null;
          if (expectedVersion !== undefined && latestTitle !== expectedVersion) {
            throw Object.assign(new Error('В другом браузере уже опубликована новая версия. Сравните версии в настройках облака.'), {status:409});
          }
          writePacked(transaction, title, versionBytes);
          transaction.set(pointer, {title,date:sdk.serverTimestamp()});
        });
        return {id:title,title,date};
      }
    };
  };
})();
