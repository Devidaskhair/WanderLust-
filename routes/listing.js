const express = require("express");
const router = express.Router();
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const wrapAsync = require("../utils/wrapAsync.js");
const {
  isLoggedIn,
  isOwner,
  validateListing,
  validateObjectId,
} = require("../middleware.js");
const {
  getTodayUTC,
  computeListingRating,
} = require("../utils/bookingHelpers.js");

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Index Route with Search, Category, Price, Guests, and Rating Filters
router.get(
  "/",
  wrapAsync(async (req, res) => {
    const {
      q = "",
      category = "",
      minPrice = "",
      maxPrice = "",
      guests = "",
      minRating = "",
      sort = "newest",
    } = req.query;

    const query = {};
    const andConditions = [];

    const trimmedQuery = q.trim();
    if (trimmedQuery) {
      const regex = new RegExp(escapeRegex(trimmedQuery), "i");
      andConditions.push({
        $or: [{ title: regex }, { location: regex }, { country: regex }],
      });
    }

    if (category && Listing.CATEGORIES.includes(category)) {
      if (category === "Trending") {
        andConditions.push({
          $or: [{ category: "Trending" }, { category: { $exists: false } }],
        });
      } else {
        andConditions.push({ category });
      }
    }

    const minP = minPrice !== "" ? Number(minPrice) : null;
    const maxP = maxPrice !== "" ? Number(maxPrice) : null;
    if (minP !== null && !Number.isNaN(minP) && minP >= 0) {
      andConditions.push({ price: { $gte: minP } });
    }
    if (maxP !== null && !Number.isNaN(maxP) && maxP >= 0) {
      andConditions.push({ price: { $lte: maxP } });
    }

    const guestNum = guests !== "" ? Number(guests) : null;
    if (guestNum !== null && Number.isInteger(guestNum) && guestNum >= 1) {
      if (guestNum <= 4) {
        andConditions.push({
          $or: [
            { maxGuests: { $gte: guestNum } },
            { maxGuests: { $exists: false } },
          ],
        });
      } else {
        andConditions.push({ maxGuests: { $gte: guestNum } });
      }
    }

    if (andConditions.length > 0) {
      query.$and = andConditions;
    }

    let sortOption = { _id: -1 };
    if (sort === "price_asc") sortOption = { price: 1 };
    else if (sort === "price_desc") sortOption = { price: -1 };

    const rawListings = await Listing.find(query)
      .populate("reviews", "rating")
      .sort(sortOption);

    const minRatingNum = minRating !== "" ? Number(minRating) : 0;

    let allListings = rawListings.map((lst) => {
      const obj = lst.toObject();
      const stats = computeListingRating(lst.reviews);
      obj.avgRating = stats.avgRating;
      obj.reviewCount = stats.reviewCount;
      return obj;
    });

    if (!Number.isNaN(minRatingNum) && minRatingNum > 0) {
      allListings = allListings.filter(
        (lst) => lst.reviewCount > 0 && lst.avgRating >= minRatingNum
      );
    }

    if (sort === "rating_desc") {
      allListings.sort((a, b) => b.avgRating - a.avgRating || b.reviewCount - a.reviewCount);
    }

    res.render("listings/index.ejs", {
      allListings,
      categories: Listing.CATEGORIES,
      filters: {
        q: trimmedQuery,
        category,
        minPrice,
        maxPrice,
        guests,
        minRating,
        sort,
      },
    });
  })
);

// New Route
router.get("/new", isLoggedIn, (req, res) => {
  res.render("listings/new.ejs", { categories: Listing.CATEGORIES });
});

// Show Route
router.get(
  "/:id",
  validateObjectId("id", "/listings"),
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id)
      .populate({
        path: "reviews",
        options: { sort: { createdAt: -1 } },
        populate: {
          path: "author",
          select: "username",
        },
      })
      .populate("owner", "username createdAt");

    if (!listing) {
      req.flash("error", "Listing does not exist!");
      return res.redirect("/listings");
    }

    const ratingStats = computeListingRating(listing.reviews);

    // Fetch upcoming confirmed date ranges for availability hint (no user data exposed)
    const today = getTodayUTC();
    const bookedRanges = await Booking.find({
      listing: listing._id,
      status: "Confirmed",
      checkOut: { $gte: today },
    })
      .select("checkIn checkOut -_id")
      .sort({ checkIn: 1 })
      .limit(10);

    res.render("listings/show.ejs", {
      listing,
      ratingStats,
      bookedRanges,
      todayISO: today.toISOString().slice(0, 10),
    });
  })
);

// Create Route
router.post(
  "/",
  isLoggedIn,
  validateListing,
  wrapAsync(async (req, res) => {
    const listingData = new Listing(req.body.listing);
    listingData.owner = req.user._id;
    await listingData.save();
    req.flash("success", "New listing created successfully!");
    res.redirect(`/listings/${listingData._id}`);
  })
);

// Edit Route
router.get(
  "/:id/edit",
  isLoggedIn,
  validateObjectId("id", "/listings"),
  isOwner,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      req.flash("error", "Listing does not exist!");
      return res.redirect("/listings");
    }
    res.render("listings/edit.ejs", {
      listing,
      categories: Listing.CATEGORIES,
    });
  })
);

// Update Route
router.put(
  "/:id",
  isLoggedIn,
  validateObjectId("id", "/listings"),
  isOwner,
  validateListing,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    await Listing.findByIdAndUpdate(
      id,
      { ...req.body.listing },
      { runValidators: true }
    );
    req.flash("success", "Listing updated successfully!");
    res.redirect(`/listings/${id}`);
  })
);

// Delete Route
router.delete(
  "/:id",
  isLoggedIn,
  validateObjectId("id", "/listings"),
  isOwner,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    await Listing.findByIdAndDelete(id);
    req.flash("success", "Listing deleted successfully.");
    res.redirect("/listings");
  })
);

module.exports = router;
