const button = document.querySelector('[data-stats-switch]');
const KEY = 'sb-no-stats';
const show = () => {
    button.textContent = localStorage.getItem(KEY) === '1' ? 'Start counting my visits again' : 'Stop counting my visits';
};
button.addEventListener('click', () => {
    if (localStorage.getItem(KEY) === '1') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '1');
    show();
});
show();
