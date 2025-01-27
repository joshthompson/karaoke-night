(function () {
  // Start
  console.log('okay!')
  createDialog();
})();

function createDialog() {
  const dialogElement = document.createElement('dialog');
  dialogElement.setAttribute('data-ytk', true);
  dialogElement.classList.add('ytkaraoke-add-song');
  dialogElement.innerHTML = `
    hi there
  `;
  document.body.appendChild(dialogElement)
}