const Booking = require("../models/booking.js");

/**
 * Parse a YYYY-MM-DD string or Date into UTC midnight Date.
 * Returns null if invalid.
 */
function parseUTCDate(input) {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return new Date(
      Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate())
    );
  }
  const str = String(input).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const d = new Date(Date.UTC(year, month, day));
    if (
      d.getUTCFullYear() === year &&
      d.getUTCMonth() === month &&
      d.getUTCDate() === day
    ) {
      return d;
    }
    return null;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(
    Date.UTC(
      parsed.getUTCFullYear(),
      parsed.getUTCMonth(),
      parsed.getUTCDate()
    )
  );
}

function getTodayUTC() {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
}

/**
 * Automatically mark Confirmed bookings whose checkOut is before today as Completed.
 */
async function syncCompletedBookings(filter = {}) {
  const today = getTodayUTC();
  await Booking.updateMany(
    {
      ...filter,
      status: "Confirmed",
      checkOut: { $lt: today },
    },
    { $set: { status: "Completed" } }
  );
}

function calculateNights(checkInDate, checkOutDate) {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((checkOutDate - checkInDate) / msPerDay);
}

function computeListingRating(reviews = []) {
  if (!Array.isArray(reviews) || reviews.length === 0) {
    return { avgRating: 0, reviewCount: 0 };
  }
  const valid = reviews.filter((r) => typeof r.rating === "number");
  if (valid.length === 0) {
    return { avgRating: 0, reviewCount: 0 };
  }
  const sum = valid.reduce((acc, r) => acc + r.rating, 0);
  return {
    avgRating: Number((sum / valid.length).toFixed(1)),
    reviewCount: valid.length,
  };
}

module.exports = {
  parseUTCDate,
  getTodayUTC,
  syncCompletedBookings,
  calculateNights,
  computeListingRating,
};
