(() => {
  'use strict';
  const button = document.getElementById('whyVectorizeButton');
  const dialog = document.getElementById('whyVectorizeDialog');
  const close = document.getElementById('whyVectorizeClose');
  if (!button || !dialog || !close) return;
  button.addEventListener('click', () => {
    if (!dialog.open) dialog.showModal();
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right ||
        event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => button.focus());
})();
