(() => {
  'use strict';
  const chunkSize = 640 * 1024;
  const maxBytes = 8 * 1024 * 1024;
  const maxPackedBytes = 6 * 1024 * 1024;
  const versionPattern = /^SKOS_V_\d{17}_[a-f0-9]{8}$/;
  const required = ['orgs', 'skus', 'reports', 'itemSales', 'dds'];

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
    const chunks = Math.ceil(packed.length / chunkSize);
    return {raw:source.size,packed:packed.length,chunks,maxBytes,maxPackedBytes};
  };

  async function compress(value) {
    const source = snapshotBlob(value);
    if (source.size > maxBytes) throw Object.assign(new Error('Снимок слишком велик.'), {status:413});
    return gzipBytes(source);
  }

  async function expand(blocks) {
    const raw = await gzipBytes(new Blob(blocks), true);
    return validate(await new Response(raw).json());
  }

  window.makeSkosFirestore = function (sdk, db, config, currentUid) {
    const pointer = sdk.doc(db, 'skosCloud', 'latest');
    const versions = sdk.collection(db, 'skosVersions');
    const versionRef = title => sdk.doc(versions, title);
    const parts = title => sdk.collection(versionRef(title), 'chunks');
    const dateString = date => date?.toDate().toISOString();

    async function latest() {
      const result = await sdk.getDocFromServer(pointer);
      if (!result.exists()) return null;
      const {title, date} = result.data();
      return {id:title, title, date:dateString(date)};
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
        return result.docs.map(doc => doc.id).filter(title => versionPattern.test(title));
      },
      async publicationPage(cursor) {
        const pageSize = 20;
        const order = sdk.orderBy('date', 'desc');
        const queries = cursor ? [order,sdk.startAfter(cursor)] : [order];
        const result = await sdk.getDocsFromServer(sdk.query(versions,...queries,sdk.limit(pageSize)));
        const rows = result.docs.filter(doc=>versionPattern.test(doc.id))
          .map(doc=>({id:doc.id,date:dateString(doc.data().date)}));
        return {rows,cursor:result.size===pageSize ? result.docs.at(-1) : null};
      },
      async version(title) {
        if (!versionPattern.test(title)) throw new Error('Неверная версия.');
        const metadata = await sdk.getDocFromServer(versionRef(title));
        if (!metadata.exists()) throw new Error('Версия отсутствует.');
        const {date, chunks} = metadata.data();
        const result = await sdk.getDocsFromServer(parts(title));
        const byId = new Map(result.docs.map(doc => [doc.id, doc.data().bytes]));
        const blocks = Array.from({length:chunks}, (_, i) => byId.get(String(i).padStart(2, '0'))?.toUint8Array());
        if (blocks.some(block => !block) || result.size !== chunks) throw new Error('Версия неполная.');
        return {id:title,title,date:dateString(date),snapshot:await expand(blocks)};
      },
      async publish(value, expectedVersion) {
        if (currentUid() !== config.ownerUid) throw Object.assign(new Error('Только чтение.'), {status:403});
        const packed = await compress(value);
        const date = new Date().toISOString();
        const title = 'SKOS_V_' + date.replace(/\D/g, '') + '_' + crypto.randomUUID().slice(0, 8);
        const chunks = Math.ceil(packed.length / chunkSize);
        if (packed.length > maxPackedBytes) throw Object.assign(new Error('Снимок слишком велик.'), {status:413});
        await sdk.runTransaction(db, async transaction => {
          const current = await transaction.get(pointer);
          const latestTitle = current.exists() ? current.data().title : null;
          if (expectedVersion !== undefined && latestTitle !== expectedVersion) {
            throw Object.assign(new Error('В другом браузере уже опубликована новая версия. Сравните версии в настройках облака.'), {status:409});
          }
          transaction.set(versionRef(title), {date:sdk.serverTimestamp(),chunks});
          for (let i = 0; i < chunks; i++) {
            const bytes = sdk.Bytes.fromUint8Array(packed.subarray(i * chunkSize, (i + 1) * chunkSize));
            transaction.set(sdk.doc(parts(title), String(i).padStart(2, '0')), {bytes});
          }
          transaction.set(pointer, {title,date:sdk.serverTimestamp()});
        });
        return {id:title,title,date};
      }
    };
  };
})();
