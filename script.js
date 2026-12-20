// Shared by login.html and index.html (home page), so every part checks
// that its elements exist before using them.

function showForm(formId) {
    // Hide all form boxes
    document.querySelectorAll('.form-box').forEach(box => {
        box.classList.remove('active');
    });

    // Show the selected form
    document.getElementById(formId).classList.add('active');
}

// Switch between login and register without adding "#" to the URL
document.querySelectorAll('a[data-target]').forEach(link => {
    link.addEventListener('click', function (e) {
        e.preventDefault();
        showForm(link.dataset.target);
    });
});

// No backend yet: stop the page from reloading and tell the user
document.querySelectorAll('.form-box form').forEach(form => {
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        const message = form.querySelector('.form-message');
        if (message) {
            message.textContent = 'Accounts are not available yet. Check back soon!';
        }
    });
});

// Show/Hide buttons: each one names its password field in data-for
document.querySelectorAll('.toggle-password').forEach(toggle => {
    const passwordField = document.getElementById(toggle.dataset.for);
    if (!passwordField) return;

    toggle.addEventListener('click', function () {
        const show = passwordField.type === 'password';
        passwordField.type = show ? 'text' : 'password';
        toggle.textContent = show ? 'Hide' : 'Show';
        toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
});
