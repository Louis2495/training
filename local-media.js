function openMedia() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('uptrack-video-files', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('videos');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function mediaFile(id, operation, file) {
  const db = await openMedia();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('videos', operation === 'get' ? 'readonly' : 'readwrite');
      const store = transaction.objectStore('videos');
      const request = operation === 'put' ? store.put(file, id) : store[operation](id);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}
