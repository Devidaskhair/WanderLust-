const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const Review = require("../models/review.js");
const User = require("../models/user.js");
const { isLoggedIn } = require("../middleware.js");
const {
  getTodayUTC,
  syncCompletedBookings,
  computeListingRating,
} = require("../utils/bookingHelpers.js");

// User Dashboard (/dashboard)
router.get(
  "/",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    await syncCompletedBookings({ user: req.user._id });

    const [myListings, myBookings, userDoc, rawReviews] = await Promise.all([
      Listing.find({ owner: req.user._id }).populate("reviews").sort({ _id: -1 }),
      Booking.find({ user: req.user._id })
        .populate("listing")
        .sort({ createdAt: -1 }),
      User.findById(req.user._id).populate({
        path: "wishlist",
        populate: { path: "reviews" },
      }),
      Review.find({ author: req.user._id })
        .populate("listing", "title location country image")
        .sort({ createdAt: -1 }),
    ]);

    // Fallback for any legacy reviews that lacked the listing ObjectId field
    const missingListingReviewIds = rawReviews
      .filter((r) => !r.listing)
      .map((r) => r._id);

    let fallbackListingsByReview = new Map();
    if (missingListingReviewIds.length > 0) {
      const matchedListings = await Listing.find({
        reviews: { $in: missingListingReviewIds },
      }).select("title location country image reviews");
      for (const lst of matchedListings) {
        for (const revId of lst.reviews) {
          fallbackListingsByReview.set(revId.toString(), lst);
        }
      }
    }

    const myReviews = rawReviews.map((r) => {
      const obj = r.toObject();
      if (!obj.listing) {
        obj.listing = fallbackListingsByReview.get(r._id.toString()) || null;
      }
      return obj;
    });

    const wishlistListings = (userDoc && userDoc.wishlist ? userDoc.wishlist : [])
      .filter(Boolean)
      .map((lst) => {
        const obj = lst.toObject();
        const stats = computeListingRating(lst.reviews);
        obj.avgRating = stats.avgRating;
        obj.reviewCount = stats.reviewCount;
        return obj;
      });

    const formattedListings = myListings.map((lst) => {
      const obj = lst.toObject();
      const stats = computeListingRating(lst.reviews);
      obj.avgRating = stats.avgRating;
      obj.reviewCount = stats.reviewCount;
      return obj;
    });

    const activeTab = req.query.tab || "overview";

    res.render("dashboard/index.ejs", {
      profileUser: userDoc || req.user,
      myListings: formattedListings,
      myBookings,
      wishlistListings,
      myReviews,
      activeTab,
    });
  })
);

// Host / Listing Owner Dashboard (/dashboard/host)
router.get(
  "/host",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    const ownedListings = await Listing.find({ owner: req.user._id })
      .populate("reviews")
      .sort({ _id: -1 });

    const ownedListingIds = ownedListings.map((l) => l._id);

    if (ownedListingIds.length > 0) {
      await syncCompletedBookings({ listing: { $in: ownedListingIds } });
    }

    const hostBookings =
      ownedListingIds.length > 0
        ? await Booking.find({ listing: { $in: ownedListingIds } })
            .populate("listing", "title location country price image")
            .populate("user", "username")
            .sort({ checkIn: 1, createdAt: -1 })
        : [];

    const today = getTodayUTC();

    // Count bookings and earnings per listing
    const bookingCountMap = new Map();
    const earningsMap = new Map();

    let totalBookingsCount = hostBookings.length;
    let pendingBookingsCount = 0;
    let upcomingBookingsCount = 0;
    let totalEarnings = 0;

    for (const b of hostBookings) {
      const lid = b.listing ? b.listing._id.toString() : null;
      if (lid) {
        bookingCountMap.set(lid, (bookingCountMap.get(lid) || 0) + 1);
      }

      if (b.status === "Pending") {
        pendingBookingsCount += 1;
      }

      if (b.status === "Confirmed" && b.checkOut >= today) {
        upcomingBookingsCount += 1;
      }

      if (b.status === "Confirmed" || b.status === "Completed") {
        totalEarnings += b.totalPrice || 0;
        if (lid) {
          earningsMap.set(lid, (earningsMap.get(lid) || 0) + (b.totalPrice || 0));
        }
      }
    }

    const pendingRequests = hostBookings.filter((b) => b.status === "Pending");

    const listingsWithStats = ownedListings.map((lst) => {
      const obj = lst.toObject();
      const stats = computeListingRating(lst.reviews);
      obj.avgRating = stats.avgRating;
      obj.reviewCount = stats.reviewCount;
      obj.bookingCount = bookingCountMap.get(lst._id.toString()) || 0;
      obj.earnings = earningsMap.get(lst._id.toString()) || 0;
      return obj;
    });

    res.render("dashboard/host.ejs", {
      listings: listingsWithStats,
      hostBookings,
      pendingRequests,
      metrics: {
        listingsCount: ownedListings.length,
        totalBookings: totalBookingsCount,
        pendingBookings: pendingBookingsCount,
        upcomingBookings: upcomingBookingsCount,
        totalEarnings,
      },
    });
  })
);

module.exports = router;
