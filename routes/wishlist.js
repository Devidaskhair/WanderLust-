const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const User = require("../models/user.js");
const Listing = require("../models/listing.js");
const { isLoggedIn, validateObjectId } = require("../middleware.js");
const { computeListingRating } = require("../utils/bookingHelpers.js");

// Dedicated Wishlist page
router.get(
  "/",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const user = await User.findById(req.user._id).populate({
      path: "wishlist",
      populate: { path: "reviews" },
    });

    const savedListings = (user && user.wishlist ? user.wishlist : [])
      .filter(Boolean)
      .map((listing) => {
        const obj = listing.toObject();
        const stats = computeListingRating(listing.reviews);
        obj.avgRating = stats.avgRating;
        obj.reviewCount = stats.reviewCount;
        return obj;
      });

    res.render("wishlist/index.ejs", { savedListings });
  })
);

// Toggle listing in user's wishlist (adds if missing, removes if present)
router.post(
  "/:listingId/toggle",
  isLoggedIn,
  validateObjectId("listingId", "/listings"),
  wrapAsync(async (req, res) => {
    const { listingId } = req.params;
    const listing = await Listing.findById(listingId);
    if (!listing) {
      if (
        req.xhr ||
        (req.headers.accept && req.headers.accept.includes("application/json"))
      ) {
        return res
          .status(404)
          .json({ ok: false, message: "Listing does not exist." });
      }
      req.flash("error", "Listing does not exist.");
      return res.redirect("/listings");
    }

    const user = await User.findById(req.user._id);
    const alreadySaved = user.wishlist.some((id) => id.equals(listing._id));

    let updatedUser;
    if (alreadySaved) {
      updatedUser = await User.findByIdAndUpdate(
        req.user._id,
        { $pull: { wishlist: listing._id } },
        { new: true }
      );
    } else {
      updatedUser = await User.findByIdAndUpdate(
        req.user._id,
        { $addToSet: { wishlist: listing._id } },
        { new: true }
      );
    }

    const wishlisted = !alreadySaved;

    if (
      req.xhr ||
      (req.headers.accept && req.headers.accept.includes("application/json"))
    ) {
      return res.json({
        ok: true,
        wishlisted,
        wishlistCount: updatedUser.wishlist.length,
        message: wishlisted
          ? "Saved to your wishlist."
          : "Removed from your wishlist.",
      });
    }

    req.flash(
      "success",
      wishlisted ? "Saved to your wishlist." : "Removed from your wishlist."
    );
    const referer = req.get("Referer");
    res.redirect(referer || `/listings/${listingId}`);
  })
);

module.exports = router;
