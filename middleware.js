const mongoose = require("mongoose");
const Listing = require("./models/listing.js");
const Review = require("./models/review.js");
const Booking = require("./models/booking.js");
const ExpressError = require("./utils/ExpressError.js");
const {
  listingSchema,
  ReviewSchema,
  bookingSchema,
} = require("./schema.js");

module.exports.isLoggedIn = (req, res, next) => {
  if (!req.isAuthenticated()) {
    // Only store safe GET URLs for post-login redirect
    if (req.method === "GET") {
      req.session.redirectUrl = req.originalUrl;
    } else if (req.get("Referer")) {
      req.session.redirectUrl = req.get("Referer");
    }
    req.flash("error", "Please log in first to continue.");
    if (req.xhr || (req.headers.accept && req.headers.accept.includes("application/json"))) {
      return res.status(401).json({
        ok: false,
        redirect: "/login",
        message: "Please log in first to continue.",
      });
    }
    return res.redirect("/login");
  }
  next();
};

module.exports.saveRedirectUrl = (req, res, next) => {
  if (req.session.redirectUrl) {
    res.locals.redirectUrl = req.session.redirectUrl;
    delete req.session.redirectUrl;
  }
  next();
};

module.exports.validateObjectId = (paramName = "id", redirectPath = "/listings") => {
  return (req, res, next) => {
    const id = req.params[paramName];
    if (!mongoose.Types.ObjectId.isValid(id)) {
      req.flash("error", "Invalid resource ID requested.");
      return res.redirect(redirectPath);
    }
    next();
  };
};

module.exports.isOwner = async (req, res, next) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    req.flash("error", "Invalid listing ID.");
    return res.redirect("/listings");
  }
  const listing = await Listing.findById(id);
  if (!listing) {
    req.flash("error", "Listing does not exist!");
    return res.redirect("/listings");
  }
  if (!listing.owner || !listing.owner.equals(req.user._id)) {
    req.flash("error", "You do not have permission to modify this listing.");
    return res.redirect(`/listings/${id}`);
  }
  next();
};

module.exports.validateListing = (req, res, next) => {
  const { error, value } = listingSchema.validate(req.body);
  if (error) {
    const errmsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errmsg);
  }
  req.body = value;
  next();
};

module.exports.validateReview = (req, res, next) => {
  const { error, value } = ReviewSchema.validate(req.body);
  if (error) {
    const errmsg = error.details.map((el) => el.message).join(", ");
    throw new ExpressError(400, errmsg);
  }
  req.body = value;
  next();
};

module.exports.validateBooking = (req, res, next) => {
  const { error } = bookingSchema.validate(req.body);
  if (error) {
    const errmsg = error.details.map((el) => el.message).join(", ");
    req.flash("error", errmsg);
    const id = req.params.id;
    return res.redirect(id ? `/listings/${id}` : "/listings");
  }
  next();
};

module.exports.isReviewAuthor = async (req, res, next) => {
  const { id, reviewId } = req.params;
  if (
    !mongoose.Types.ObjectId.isValid(id) ||
    !mongoose.Types.ObjectId.isValid(reviewId)
  ) {
    req.flash("error", "Invalid review or listing ID.");
    return res.redirect("/listings");
  }
  const review = await Review.findById(reviewId);
  if (!review) {
    req.flash("error", "Review does not exist!");
    return res.redirect(`/listings/${id}`);
  }
  if (!review.author || !review.author.equals(req.user._id)) {
    req.flash("error", "You are not the author of this review.");
    return res.redirect(`/listings/${id}`);
  }
  next();
};

module.exports.isBookingOwner = async (req, res, next) => {
  const { bookingId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    req.flash("error", "Invalid booking ID.");
    return res.redirect("/bookings");
  }
  const booking = await Booking.findById(bookingId).populate("listing");
  if (!booking) {
    req.flash("error", "Booking does not exist.");
    return res.redirect("/bookings");
  }
  if (!booking.user.equals(req.user._id)) {
    req.flash("error", "You are not authorized to manage this booking.");
    return res.redirect("/bookings");
  }
  req.booking = booking;
  next();
};

module.exports.isListingHostForBooking = async (req, res, next) => {
  const { bookingId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    req.flash("error", "Invalid booking ID.");
    return res.redirect("/dashboard/host");
  }
  const booking = await Booking.findById(bookingId).populate("listing");
  if (!booking) {
    req.flash("error", "Booking does not exist.");
    return res.redirect("/dashboard/host");
  }
  if (
    !booking.listing ||
    !booking.listing.owner ||
    !booking.listing.owner.equals(req.user._id)
  ) {
    req.flash("error", "Only the listing host can confirm or decline this booking.");
    return res.redirect("/dashboard/host");
  }
  req.booking = booking;
  next();
};
