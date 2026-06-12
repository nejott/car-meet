function showForm(formId) {
    // Hide all form boxes
    document.querySelectorAll('.form-box').forEach(box => {
        box.classList.remove('active');
    });
    
    // Show the selected form
    document.getElementById(formId).classList.add('active');
}

const password = document.getElementById("register-password");
const toggle = document.getElementById("toggle");

toggle.addEventListener("click", function() {
    if (password.type === "password") {
        password.type = "text";
        toggle.textContent = "Hide";
    } else {
        password.type = "password";
        toggle.textContent = "Show";
    }
});