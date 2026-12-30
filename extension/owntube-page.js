// Runs on the parent's Owntube only (see pictures.js): passes the page's request for a
// picture of its own tab on to the extension, and the picture back.
(() => {
  globalThis.stopOwntubePage?.(); // the copy from before an update of the extension
  const root = document.documentElement;
  const onMessage = (e) => {
    if (e.source !== window || e.data?.owntube !== 'take-picture') return;
    const answer = (r) => window.postMessage({ owntube: 'picture', id: e.data.id, ...r }, location.origin);
    try {
      chrome.runtime.sendMessage({ type: 'take-picture' }).then((r) => answer(r || { error: 'No answer.' }), (err) => answer({ error: err.message }));
    } catch (err) {
      stop(); // the extension was updated or removed
      answer({ error: err.message });
    }
  };
  const stop = () => {
    window.removeEventListener('message', onMessage);
    delete root.dataset.owntubePictures;
  };
  globalThis.stopOwntubePage = stop;
  window.addEventListener('message', onMessage);
  root.dataset.owntubePictures = 'on'; // Owntube looks for this
})();
