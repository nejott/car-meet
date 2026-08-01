function showForm(formId) {
    // Hide all form boxes
    document.querySelectorAll('.form-box').forEach(box => {
        box.classList.remove('active');
    });
    
    // Show the selected form
    document.getElementById(formId).classList.add('active');
}

// Handle password toggle for login form
const loginPassword = document.getElementById("login-password");
const toggleButtons = document.querySelectorAll("#toggle");

if (loginPassword) {
    toggleButtons.forEach((toggle, index) => {
        toggle.addEventListener("click", function() {
            let passwordField;
            
            // Determine which password field to toggle
            if (index === 0 && loginPassword) {
                passwordField = loginPassword;
            } else {
                passwordField = document.getElementById("register-password");
            }
            
            if (passwordField) {
                if (passwordField.type === "password") {
                    passwordField.type = "text";
                    toggle.textContent = "Hide";
                } else {
                    passwordField.type = "password";
                    toggle.textContent = "Show";
                }
            }
        });
    });
}
