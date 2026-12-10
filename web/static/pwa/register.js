if (window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { updateViaCache: 'none' }).catch(error => {
    // The timer still works online if offline installation is unavailable.
    console.warn('Focus Space could not cache this release for offline use.', error);
  });
}
