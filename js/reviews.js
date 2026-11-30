(function () {
    function initializeReviews() {
        const reviewsSection = document.querySelector(".reviews-section");
        const reviewsTrack = document.querySelector(".reviews-track");

        if (!reviewsSection || !reviewsTrack) {
            return;
        }

        // Pause animation when cursor enters reviews
        reviewsSection.addEventListener("mouseenter", function () {
            reviewsTrack.style.animationPlayState = "paused";
        });

        // Resume animation when cursor leaves reviews
        reviewsSection.addEventListener("mouseleave", function () {
            reviewsTrack.style.animationPlayState = "running";
        });

        // Pause when user focuses on reviews using keyboard
        reviewsSection.addEventListener("focusin", function () {
            reviewsTrack.style.animationPlayState = "paused";
        });

        // Resume when keyboard focus leaves
        reviewsSection.addEventListener("focusout", function () {
            reviewsTrack.style.animationPlayState = "running";
        });
    }

    // Initialize immediately if HTML is already loaded
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initializeReviews);
    } else {
        initializeReviews();
    }
})();