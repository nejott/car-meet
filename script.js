function showForm(formId) {
    // Hide all form boxes
    document.querySelectorAll('.form-box').forEach(box => {
        box.classList.remove('active');
    });
    
    // Show the selected form
    document.getElementById(formId).classList.add('active');
}