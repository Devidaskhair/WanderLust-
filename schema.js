const Joi = require("joi");

const CATEGORIES = [
  "Trending",
  "Rooms",
  "Beach",
  "Mountains",
  "Cities",
  "Luxury",
  "Camping",
];

module.exports.listingSchema = Joi.object({
  listing: Joi.object({
    title: Joi.string().trim().min(2).max(120).required(),
    description: Joi.string().trim().min(5).max(2000).required(),
    image: Joi.string()
      .trim()
      .allow("")
      .optional()
      .custom((value, helpers) => {
        if (!value || /^https?:\/\/\S+$/.test(value) || /^\/(uploads|images)\/\S+$/.test(value)) {
          return value;
        }
        return helpers.error("any.invalid");
      }),
    price: Joi.number().min(0).required(),
    country: Joi.string().trim().min(2).max(80).required(),
    location: Joi.string().trim().min(2).max(120).required(),
    category: Joi.string()
      .valid(...CATEGORIES)
      .default("Trending"),
    maxGuests: Joi.number().integer().min(1).max(20).default(4),
  }).required(),
});

module.exports.ReviewSchema = Joi.object({
  review: Joi.object({
    comment: Joi.string().trim().min(2).max(1000).required(),
    rating: Joi.number().integer().min(1).max(5).required(),
  }).required(),
});

module.exports.bookingSchema = Joi.object({
  booking: Joi.object({
    checkIn: Joi.date().required(),
    checkOut: Joi.date().required(),
    guests: Joi.number().integer().min(1).max(20).required(),
  }).required(),
});
