require("dotenv").config();

const dns = require("node:dns");
if (process.env.DNS_SERVERS) {
  dns.setServers(
    process.env.DNS_SERVERS.split(",").map((server) => server.trim()).filter(Boolean)
  );
}

const express = require("express");
const app = express();
const mongoose = require("mongoose");
const path = require("path");
const ejsMate = require("ejs-mate");
const methodOverride = require("method-override");
const ExpressError = require("./utils/ExpressError.js");
const session = require("express-session");
const flash = require("connect-flash");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const User = require("./models/user.js");

const listingRouter = require("./routes/listing.js");
const reviewRouter = require("./routes/review.js");
const userRouter = require("./routes/user.js");
const bookingRouter = require("./routes/booking.js");
const wishlistRouter = require("./routes/wishlist.js");
const dashboardRouter = require("./routes/dashboard.js");

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride("_method"));
app.engine("ejs", ejsMate);
app.use(express.static(path.join(__dirname, "/public")));

const MONGO_URL = process.env.MONGO_URL;
if (!MONGO_URL) {
  throw new Error("MONGO_URL is not set. Add it to .env.");
}
  
async function main() {
  await mongoose.connect(MONGO_URL);
}

main()
  .then(() => {
    console.log("Connected to MongoDB database");
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err);
  });

const sessionOptions = {
  secret: process.env.SESSION_SECRET || "Superkey",
  resave: false,
  saveUninitialized: false,
  cookie: {
    expires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
  },
};

app.use(session(sessionOptions));
app.use(flash());

app.use(passport.initialize());
app.use(passport.session());
passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

app.use((req, res, next) => {
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.locals.currUser = req.user;
  res.locals.wishlistIds =
    req.user && Array.isArray(req.user.wishlist)
      ? req.user.wishlist.map((id) => id.toString())
      : [];
  res.locals.wishlistCount = res.locals.wishlistIds.length;
  res.locals.currentPath = req.path;
  res.locals.searchQuery = req.query.q || "";
  next();
});

// Root route redirects cleanly to main listings explorer
app.get("/", (req, res) => {
  res.redirect("/listings");
});

app.use("/listings", listingRouter);
app.use("/listings/:id/reviews", reviewRouter);
app.use("/wishlist", wishlistRouter);
app.use("/dashboard", dashboardRouter);
app.use("/", bookingRouter);
app.use("/", userRouter);

app.get("/privacy", (req, res) => {
  res.render("legal/privacy.ejs");
});

app.get("/terms", (req, res) => {
  res.render("legal/terms.ejs");
});

app.all("/{*splat}", (req, res, next) => {
  next(new ExpressError(404, "Page not found"));
});

app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }
  if (err.name === "CastError") {
    err = new ExpressError(400, "Invalid ID format.");
  } else if (err.name === "ValidationError") {
    err = new ExpressError(400, err.message);
  }
  const statusCode = err.statusCode || 500;
  const msg = err.msg || err.message || "Something went wrong";
  if (statusCode >= 500) {
    console.error(err);
  }
  res.status(statusCode).render("error.ejs", { msg, statusCode });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
