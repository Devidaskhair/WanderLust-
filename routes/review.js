const express = require("express");
const router = express.Router({ mergeParams: true });
const wrapAsync = require("../utils/wrapAsync.js");
const Review = require("../models/review.js");
const Listing = require("../models/listing.js");
const {
  validateReview,
  isLoggedIn,
  isReviewAuthor,
  validateObjectId,
} = require("../middleware.js");

// Create Review Route
router.post(
  "/",
  isLoggedIn,
  validateObjectId("id", "/listings"),
  validateReview,
  wrapAsync(async (req, res) => {
    const listing = await Listing.findById(req.params.id);
    if (!listing) {
      req.flash("error", "Listing does not exist!");
      return res.redirect("/listings");
    }

    const newReview = new Review(req.body.review);
    newReview.author = req.user._id;
    newReview.listing = listing._id;

    listing.reviews.push(newReview);
    await newReview.save();
    await listing.save();

    req.flash("success", "Thank you! Your review has been posted.");
    res.redirect(`/listings/${listing._id}`);
  })
);

// Delete Review Route (only the review author)
router.delete(
  "/:reviewId",
  isLoggedIn,
  validateObjectId("id", "/listings"),
  validateObjectId("reviewId", "/listings"),
  isReviewAuthor,
  wrapAsync(async (req, res) => {
    const { id, reviewId } = req.params;
    await Listing.findByIdAndUpdate(id, { $pull: { reviews: reviewId } });
    await Review.findByIdAndDelete(reviewId);
    req.flash("success", "Review deleted.");
    res.redirect(`/listings/${id}`);
  })
);

module.exports = router;
