(() => {
  "use strict";

  // 1. Bootstrap form validation
  const forms = document.querySelectorAll(".needs-validation");
  Array.from(forms).forEach((form) => {
    form.addEventListener(
      "submit",
      (event) => {
        if (!form.checkValidity()) {
          event.preventDefault();
          event.stopPropagation();
        }
        form.classList.add("was-validated");
      },
      false
    );
  });

  // 2. Dynamic Booking Price & Date Calculator on Listing Show Page
  const bookingForm = document.getElementById("booking-form");
  if (bookingForm) {
    const checkInInput = document.getElementById("checkIn");
    const checkOutInput = document.getElementById("checkOut");
    const nightsLabel = document.getElementById("nights-label");
    const subtotalEl = document.getElementById("subtotal-amount");
    const totalEl = document.getElementById("total-amount");
    const warningEl = document.getElementById("date-warning");
    const reserveBtn = document.getElementById("reserve-btn");

    const pricePerNight = Number(bookingForm.dataset.price || 0);

    const parseUTC = (val) => {
      if (!val) return null;
      const parts = val.split("-").map(Number);
      if (parts.length !== 3) return null;
      return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    };

    const showWarning = (msg) => {
      if (!warningEl) return;
      if (msg) {
        warningEl.textContent = msg;
        warningEl.classList.remove("d-none");
        if (reserveBtn) reserveBtn.disabled = true;
      } else {
        warningEl.textContent = "";
        warningEl.classList.add("d-none");
        if (reserveBtn) reserveBtn.disabled = false;
      }
    };

    const updateBookingSummary = () => {
      const inVal = checkInInput.value;
      const outVal = checkOutInput.value;

      if (inVal) {
        const inDate = parseUTC(inVal);
        if (inDate) {
          const nextDay = new Date(inDate.getTime() + 86400000);
          checkOutInput.min = nextDay.toISOString().slice(0, 10);
        }
      }

      if (!inVal || !outVal) {
        nightsLabel.textContent = "Select check-in & check-out dates";
        subtotalEl.textContent = "--";
        totalEl.textContent = "₹0";
        showWarning("");
        return;
      }

      const checkInDate = parseUTC(inVal);
      const checkOutDate = parseUTC(outVal);
      if (!checkInDate || !checkOutDate) return;

      const diffDays = Math.round(
        (checkOutDate - checkInDate) / (1000 * 60 * 60 * 24)
      );

      if (diffDays <= 0) {
        nightsLabel.textContent = "Invalid date range";
        subtotalEl.textContent = "--";
        totalEl.textContent = "₹0";
        showWarning("Check-out date must be after check-in date.");
        return;
      }

      showWarning("");
      const total = diffDays * pricePerNight;
      const formattedNightPrice = pricePerNight.toLocaleString("en-IN");
      const formattedTotal = total.toLocaleString("en-IN");

      nightsLabel.textContent = `₹${formattedNightPrice} × ${diffDays} night${
        diffDays > 1 ? "s" : ""
      }`;
      subtotalEl.textContent = `₹${formattedTotal}`;
      totalEl.textContent = `₹${formattedTotal}`;
    };

    checkInInput.addEventListener("change", updateBookingSummary);
    checkOutInput.addEventListener("change", updateBookingSummary);

    bookingForm.addEventListener("submit", (e) => {
      const inDate = parseUTC(checkInInput.value);
      const outDate = parseUTC(checkOutInput.value);
      if (!inDate || !outDate || outDate <= inDate) {
        e.preventDefault();
        e.stopPropagation();
        showWarning("Please select valid check-in and check-out dates.");
      }
    });
  }

  // 3. AJAX Wishlist Heart Toggle (preserves scroll and keeps navbar count synced)
  const wishlistForms = document.querySelectorAll(".wishlist-form");
  const navWishlistBadge = document.getElementById("nav-wishlist-count");

  wishlistForms.forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const response = await fetch(form.action, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
        });

        const data = await response.json();

        if (response.status === 401 && data.redirect) {
          window.location.href = data.redirect;
          return;
        }

        if (!response.ok || !data.ok) {
          form.submit();
          return;
        }

        const btn = form.querySelector("button");
        const icon = btn ? btn.querySelector("i") : null;
        const textSpan = btn ? btn.querySelector(".wishlist-btn-text") : null;

        if (btn) {
          btn.classList.toggle("active", data.wishlisted);
          btn.title = data.wishlisted
            ? "Remove from wishlist"
            : "Save to wishlist";
        }
        if (icon) {
          icon.classList.toggle("fa-solid", data.wishlisted);
          icon.classList.toggle("fa-regular", !data.wishlisted);
          if (textSpan) {
            icon.classList.toggle("text-danger", data.wishlisted);
          }
        }
        if (textSpan) {
          textSpan.textContent = data.wishlisted ? "Saved" : "Save";
        }

        if (navWishlistBadge && typeof data.wishlistCount === "number") {
          navWishlistBadge.textContent = data.wishlistCount;
        }

        // If on the /wishlist page and an item was removed, remove its card smoothly
        if (window.location.pathname === "/wishlist" && !data.wishlisted) {
          const cardCol = form.closest(".col");
          if (cardCol) {
            cardCol.remove();
            if (document.querySelectorAll(".wishlist-form").length === 0) {
              window.location.reload();
            }
          }
        }
      } catch (err) {
        form.submit();
      }
    });
  });
})();
