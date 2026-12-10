const status = document.querySelector('[role="status"]');
document.querySelector('button').addEventListener('click', () => {
  try {
    const data = localStorage.getItem('focus-space.v1');
    if (JSON.parse(data)?.version !== 1) {
      status.textContent = 'No saved Focus Space data was found in this browser at this address.';
      return;
    }
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Focus Space Browser Backup.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = 'Your Focus Space backup is ready.';
  } catch {
    status.textContent = 'This browser’s Focus Space data could not be read.';
  }
});
