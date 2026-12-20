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
        message.textContent = 'Accounts are not available yet. Check back soon!';
    });
});

const password = document.getElementById("register-password");
const toggle = document.getElementById("toggle");

toggle.addEventListener("click", function () {
    if (password.type === "password") {
        password.type = "text";
        toggle.textContent = "Hide";
        toggle.setAttribute("aria-label", "Hide password");
    } else {
        password.type = "password";
        toggle.textContent = "Show";
        toggle.setAttribute("aria-label", "Show password");
    }
});
