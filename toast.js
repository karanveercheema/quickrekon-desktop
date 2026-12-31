const q = new URLSearchParams(location.search);
document.getElementById('title').textContent = q.get('title') || 'QuickRekon';
document.getElementById('body').textContent = q.get('body') || '';
document.getElementById('card').addEventListener('click', () => window.toast.click('open'));
document.getElementById('x').addEventListener('click', (e) => { e.stopPropagation(); window.toast.click('close'); });
