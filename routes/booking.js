const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const wrapAsync = require("../utils/wrapAsync.js");
const Booking = require("../models/booking.js");
const Listing = require("../models/listing.js");
const {
  isLoggedIn,
  validateObjectId,
  validateBooking,
  isBookingOwner,
  isListingHostForBooking,
} = require("../middleware.js");
const {
  parseUTCDate,
  getTodayUTC,
  syncCompletedBookings,
  calculateNights,
} = require("../utils/bookingHelpers.js");

const VALID_STATUSES = [
  "Pending",
  "Confirmed",
  "Rejected",
  "Cancelled",
  "Completed",
];

// View logged-in user's bookings ("My Bookings")
router.get(
  "/bookings",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    await syncCompletedBookings({ user: req.user._id });

    const statusFilter = req.query.status;
    const query = { user: req.user._id };
    if (statusFilter && VALID_STATUSES.includes(statusFilter)) {
      query.status = statusFilter;
    }

    const bookings = await Booking.find(query)
      .populate({
        path: "listing",
        populate: { path: "owner", select: "username" },
      })
      .sort({ createdAt: -1 });

    res.render("bookings/index.ejs", {
      bookings,
      activeStatus: statusFilter || "All",
    });
  })
);

// Create a booking request (status starts as "Pending" for host confirmation)
router.post(
  "/listings/:id/bookings",
  isLoggedIn,
  validateObjectId("id", "/listings"),
  validateBooking,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      req.flash("error", "Listing does not exist.");
      return res.redirect("/listings");
    }

    if (listing.owner && listing.owner.equals(req.user._id)) {
      req.flash("error", "You cannot book your own listing.");
      return res.redirect(`/listings/${id}`);
    }

    const { checkIn, checkOut, guests } = req.body.booking;
    const checkInDate = parseUTCDate(checkIn);
    const checkOutDate = parseUTCDate(checkOut);
    const today = getTodayUTC();

    if (!checkInDate || !checkOutDate) {
      req.flash("error", "Please enter valid check-in and check-out dates.");
      return res.redirect(`/listings/${id}`);
    }

    if (checkInDate < today) {
      req.flash("error", "Check-in date cannot be in the past.");
      return res.redirect(`/listings/${id}`);
    }

    if (checkOutDate <= checkInDate) {
      req.flash("error", "Check-out date must be after check-in date.");
      return res.redirect(`/listings/${id}`);
    }

    const guestCount = Number(guests);
    const capacity = listing.maxGuests || 4;
    if (!Number.isInteger(guestCount) || guestCount < 1) {
      req.flash("error", "Guests must be at least 1.");
      return res.redirect(`/listings/${id}`);
    }
    if (guestCount > capacity) {
      req.flash(
        "error",
        `This listing supports a maximum of ${capacity} guest${capacity > 1 ? "s" : ""}.`
      );
      return res.redirect(`/listings/${id}`);
    }

    // Check overlapping confirmed bookings for this listing
    const overlappingBooking = await Booking.findOne({
      listing: listing._id,
      status: "Confirmed",
      checkIn: { $lt: checkOutDate },
      checkOut: { $gt: checkInDate },
    });

    if (overlappingBooking) {
      req.flash(
        "error",
        "Selected dates overlap with an existing confirmed reservation. Please choose different dates."
      );
      return res.redirect(`/listings/${id}`);
    }

    // Prevent duplicate active booking request by the same user for overlapping dates
    const duplicateBooking = await Booking.findOne({
      user: req.user._id,
      listing: listing._id,
      status: { $in: ["Pending", "Confirmed"] },
      checkIn: { $lt: checkOutDate },
      checkOut: { $gt: checkInDate },
    });
    if (duplicateBooking) {
      req.flash(
        "error",
        "You already have a pending or confirmed booking overlapping these dates."
      );
      return res.redirect(`/bookings/${duplicateBooking._id}`);
    }

    // Always compute nights and totalPrice strictly on the server
    const nights = calculateNights(checkInDate, checkOutDate);
    if (nights < 1) {
      req.flash("error", "Booking must be for at least 1 night.");
      return res.redirect(`/listings/${id}`);
    }

    const pricePerNight = Number(listing.price) || 0;
    const totalPrice = nights * pricePerNight;

    const newBooking = new Booking({
      user: req.user._id,
      listing: listing._id,
      checkIn: checkInDate,
      checkOut: checkOutDate,
      guests: guestCount,
      nights,
      pricePerNight,
      totalPrice,
      status: "Pending",
    });

    await newBooking.save();
    req.flash(
      "success",
      `Booking request sent to the host for ${nights} night${nights > 1 ? "s" : ""}! Awaiting host confirmation.`
    );
    res.redirect(`/bookings/${newBooking._id}`);
  })
);

// View booking details (allowed for booking guest or listing owner)
router.get(
  "/bookings/:bookingId",
  isLoggedIn,
  validateObjectId("bookingId", "/bookings"),
  wrapAsync(async (req, res) => {
    const { bookingId } = req.params;
    await syncCompletedBookings({ _id: new mongoose.Types.ObjectId(bookingId) });

    const booking = await Booking.findById(bookingId)
      .populate({
        path: "listing",
        populate: { path: "owner", select: "username" },
      })
      .populate("user", "username");

    if (!booking) {
      req.flash("error", "Booking not found.");
      return res.redirect("/bookings");
    }

    const isGuest = booking.user && booking.user._id.equals(req.user._id);
    const isHost =
      booking.listing &&
      booking.listing.owner &&
      booking.listing.owner._id.equals(req.user._id);

    if (!isGuest && !isHost) {
      req.flash("error", "You are not authorized to view this booking.");
      return res.redirect("/bookings");
    }

    res.render("bookings/show.ejs", { booking, isGuest, isHost });
  })
);

// Host confirms a Pending booking
router.patch(
  "/bookings/:bookingId/confirm",
  isLoggedIn,
  isListingHostForBooking,
  wrapAsync(async (req, res) => {
    const booking = req.booking;
    const redirectTarget =
      req.query.from === "detail"
        ? `/bookings/${booking._id}`
        : "/dashboard/host";

    if (booking.status !== "Pending") {
      req.flash(
        "error",
        `Only pending bookings can be confirmed (current status: ${booking.status}).`
      );
      return res.redirect(redirectTarget);
    }

    const today = getTodayUTC();
    if (booking.checkOut <= today) {
      req.flash("error", "Cannot confirm a booking whose dates have already passed.");
      return res.redirect(redirectTarget);
    }

    // Re-check overlap against other already Confirmed bookings
    const conflict = await Booking.findOne({
      _id: { $ne: booking._id },
      listing: booking.listing._id,
      status: "Confirmed",
      checkIn: { $lt: booking.checkOut },
      checkOut: { $gt: booking.checkIn },
    });

    if (conflict) {
      req.flash(
        "error",
        "Cannot confirm: these dates overlap with another confirmed booking."
      );
      return res.redirect(redirectTarget);
    }

    booking.status = "Confirmed";
    await booking.save();
    req.flash("success", "Booking has been confirmed!");
    res.redirect(redirectTarget);
  })
);

// Host rejects/declines a Pending booking
router.patch(
  "/bookings/:bookingId/reject",
  isLoggedIn,
  isListingHostForBooking,
  wrapAsync(async (req, res) => {
    const booking = req.booking;
    const redirectTarget =
      req.query.from === "detail"
        ? `/bookings/${booking._id}`
        : "/dashboard/host";

    if (booking.status !== "Pending") {
      req.flash(
        "error",
        `Only pending bookings can be declined (current status: ${booking.status}).`
      );
      return res.redirect(redirectTarget);
    }

    booking.status = "Rejected";
    await booking.save();
    req.flash("success", "Booking request has been declined.");
    res.redirect(redirectTarget);
  })
);

// Cancel a booking (only the guest who booked it, when Pending or Confirmed)
router.patch(
  "/bookings/:bookingId/cancel",
  isLoggedIn,
  isBookingOwner,
  wrapAsync(async (req, res) => {
    const booking = req.booking;
    const redirectBack =
      req.query.from === "detail" ? `/bookings/${booking._id}` : "/bookings";

    if (!["Pending", "Confirmed"].includes(booking.status)) {
      req.flash(
        "error",
        `Bookings with status "${booking.status}" cannot be cancelled.`
      );
      return res.redirect(redirectBack);
    }
    if (booking.checkOut < getTodayUTC()) {
      req.flash("error", "Completed bookings cannot be cancelled.");
      return res.redirect(redirectBack);
    }

    booking.status = "Cancelled";
    await booking.save();

    req.flash("success", "Booking has been cancelled.");
    res.redirect(redirectBack);
  })
);

module.exports = router;
