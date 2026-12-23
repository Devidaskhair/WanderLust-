const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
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

const uploadDirectory = path.join(__dirname, "..", "public", "uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (req, file, cb) => {
      const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
      cb(null, `${uniqueSuffix}${path.extname(file.originalname).toLowerCase()}`);
    },
  }),
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) return cb(null, true);
    cb(new Error("Only image files can be uploaded."));
  },
  limits: { fileSize: 5 * 1024 * 1024 },
});

function parseMultipartListing(req, res, next) {
  if (!req.body) return next();

  const listing = {};
  for (const [key, value] of Object.entries(req.body)) {
    const match = key.match(/^listing\[([^\]]+)\]$/);
    if (match) listing[match[1]] = value;
  }

  if (Object.keys(listing).length > 0) req.body = { listing };
  next();
}

function uploadedImagePath(req) {
  return req.file ? `/uploads/${req.file.filename}` : null;
}

function removeUploadedImage(image) {
  if (typeof image !== "string" || !image.startsWith("/uploads/")) return;
  const filename = path.basename(image);
  const filepath = path.join(uploadDirectory, filename);
  if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
}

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
  upload.single("imageFile"),
  parseMultipartListing,
  validateListing,
  wrapAsync(async (req, res) => {
    const listingData = new Listing(req.body.listing);
    const uploadedImage = uploadedImagePath(req);
    if (uploadedImage) listingData.image = uploadedImage;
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
  upload.single("imageFile"),
  parseMultipartListing,
  validateListing,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const existingListing = await Listing.findById(id).select("image");
    const uploadedImage = uploadedImagePath(req);
    if (uploadedImage) {
      req.body.listing.image = uploadedImage;
    }
    await Listing.findByIdAndUpdate(
      id,
      { ...req.body.listing },
      { runValidators: true }
    );
    if (uploadedImage && existingListing && existingListing.image !== uploadedImage) {
      removeUploadedImage(existingListing.image);
    }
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
