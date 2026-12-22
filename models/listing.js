const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const Review = require("./review.js");
const Booking = require("./booking.js");

const CATEGORIES = [
  "Trending",
  "Rooms",
  "Beach",
  "Mountains",
  "Cities",
  "Luxury",
  "Camping",
];

const DEFAULT_IMAGE =
  "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=800&q=60";

const listingSchema = new Schema({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  description: {
    type: String,
    trim: true,
  },
  image: {
    type: String,
    default: DEFAULT_IMAGE,
    set: (v) => (v === "" ? DEFAULT_IMAGE : v),
  },
  price: {
    type: Number,
    required: true,
    min: 0,
  },
  location: {
    type: String,
    required: true,
    trim: true,
  },
  country: {
    type: String,
    required: true,
    trim: true,
  },
  category: {
    type: String,
    enum: CATEGORIES,
    default: "Trending",
  },
  maxGuests: {
    type: Number,
    default: 4,
    min: 1,
    max: 20,
  },
  reviews: [
    {
      type: Schema.Types.ObjectId,
      ref: "Review",
    },
  ],
  owner: {
    type: Schema.Types.ObjectId,
    ref: "User",
  },
});

listingSchema.post("findOneAndDelete", async (listing) => {
  if (listing) {
    await Review.deleteMany({
      _id: {
        $in: listing.reviews,
      },
    });
    await Booking.deleteMany({ listing: listing._id });
    const User = mongoose.model("User");
    await User.updateMany(
      { wishlist: listing._id },
      { $pull: { wishlist: listing._id } }
    );
  }
});

listingSchema.statics.CATEGORIES = CATEGORIES;

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
