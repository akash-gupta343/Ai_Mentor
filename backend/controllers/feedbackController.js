import CourseFeedback from "../models/CourseFeedback.js";
import Course from "../models/Course.js";
import { sequelize } from "../config/db.js";
import {
  AppError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  forwardError,
} from "../utils/error.js";

import {
  MAX_REVIEW_LENGTH,
  DEFAULT_FEEDBACK_PAGE_SIZE,
  MAX_FEEDBACK_PAGE_SIZE,
} from "../schemas/courseSchema.js";

const parsePositiveCourseId = (raw) => {
  const courseId = Number.parseInt(raw, 10);
  if (!Number.isInteger(courseId) || courseId <= 0 || String(courseId) !== String(raw).trim()) {
    return null;
  }
  return courseId;
};

const parsePagination = (query = {}) => {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_FEEDBACK_PAGE_SIZE)
      : DEFAULT_FEEDBACK_PAGE_SIZE;
  return { page, limit, offset: (page - 1) * limit };
};

/* ===========================
   SUBMIT / UPDATE FEEDBACK
=========================== */
export const submitFeedback = async (req, res, next) => {
  try {
    const courseId = parsePositiveCourseId(req.params.courseId);
    if (!courseId) {
      return forwardError(next, res, new BadRequestError("Invalid course ID"));
    }

    const { rating, review } = req.body;
    const userId = req.user.id;

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return forwardError(
        next,
        res,
        new BadRequestError("Rating must be an integer between 1 and 5"),
      );
    }

    if (review !== undefined && typeof review !== "string") {
      return forwardError(next, res, new BadRequestError("Review must be a string"));
    }

    const trimmedReview = review?.trim() || "";
    if (trimmedReview.length > MAX_REVIEW_LENGTH) {
      return forwardError(
        next,
        res,
        new BadRequestError(`Review must be ${MAX_REVIEW_LENGTH} characters or less`),
      );
    }

    // Only enrolled users can leave feedback
    const purchasedCourses = req.user.purchasedCourses || [];
    const isEnrolled = purchasedCourses.some((c) => String(c.courseId) === String(courseId));
    if (!isEnrolled) {
      return forwardError(next, res, new ForbiddenError("You must be enrolled to leave a review."));
    }

    // Upsert: one review per user per course
    const [feedback, created] = await CourseFeedback.findOrCreate({
      where: { courseId, userId },
      defaults: {
        courseId,
        userId,
        rating,
        review: trimmedReview,
        userName: req.user.name || req.user.firstName || "Student",
        userAvatar: req.user.avatar_url || null,
      },
    });

    if (!created) {
      await feedback.update({
        rating,
        review: trimmedReview,
        userName: req.user.name || req.user.firstName || "Student",
        userAvatar: req.user.avatar_url || null,
      });
    }

    // Recompute average rating for the course
    const result = await CourseFeedback.findAll({
      where: { courseId },
      attributes: [
        [sequelize.fn("AVG", sequelize.col("rating")), "avgRating"],
        [sequelize.fn("COUNT", sequelize.col("id")), "totalReviews"],
      ],
      raw: true,
    });

    const avgRating = parseFloat(result[0]?.avgRating || 0).toFixed(1);
    const totalReviews = parseInt(result[0]?.totalReviews || 0, 10);

    await Course.update({ rating: parseFloat(avgRating) }, { where: { id: courseId } });

    return res.status(created ? 201 : 200).json({
      message: created ? "Review submitted!" : "Review updated!",
      feedback: {
        id: feedback.id,
        rating: feedback.rating,
        review: feedback.review,
        userName: feedback.userName,
        userAvatar: feedback.userAvatar,
        createdAt: feedback.createdAt,
        updatedAt: feedback.updatedAt,
      },
      avgRating,
      totalReviews,
    });
  } catch (error) {
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Failed to submit review",
      ),
      error,
    );
  }
};

/* ===========================
   GET FEEDBACK FOR A COURSE
=========================== */
export const getCourseFeedback = async (req, res, next) => {
  try {
    const courseId = parsePositiveCourseId(req.params.courseId);
    if (!courseId) {
      return forwardError(next, res, new BadRequestError("Invalid course ID"));
    }

    const { page, limit, offset } = parsePagination(req.validatedQuery ?? req.query);

    const { count, rows: feedbacks } = await CourseFeedback.findAndCountAll({
      where: { courseId },
      order: [
        ["createdAt", "DESC"],
        ["id", "DESC"],
      ],
      limit,
      offset,
    });

    const result = await CourseFeedback.findAll({
      where: { courseId },
      attributes: [
        [sequelize.fn("AVG", sequelize.col("rating")), "avgRating"],
        [sequelize.fn("COUNT", sequelize.col("id")), "totalReviews"],
      ],
      raw: true,
    });

    const breakdownRows = await CourseFeedback.findAll({
      where: { courseId },
      attributes: ["rating", [sequelize.fn("COUNT", sequelize.col("id")), "count"]],
      group: ["rating"],
      raw: true,
    });

    // Rating breakdown: how many 1–5 star reviews
    const breakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    breakdownRows.forEach((row) => {
      const star = Number(row.rating);
      if (star >= 1 && star <= 5) {
        breakdown[star] = parseInt(row.count || 0, 10);
      }
    });

    const total = Number.isInteger(count) ? count : parseInt(result[0]?.totalReviews || 0, 10);
    const totalReviews = parseInt(result[0]?.totalReviews || 0, 10);
    const totalPages = total > 0 ? Math.ceil(total / limit) : 0;

    return res.json({
      avgRating: parseFloat(result[0]?.avgRating || 0).toFixed(1),
      totalReviews,
      breakdown,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1 && totalPages > 0,
      },
      reviews: feedbacks.map((f) => ({
        id: f.id,
        rating: f.rating,
        review: f.review,
        userName: f.userName,
        userAvatar: f.userAvatar,
        createdAt: f.createdAt,
        updatedAt: f.updatedAt,
      })),
    });
  } catch (error) {
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Failed to load reviews",
      ),
      error,
    );
  }
};

/* ===========================
   GET CURRENT USER'S FEEDBACK
=========================== */
export const getMyFeedback = async (req, res, next) => {
  try {
    const courseId = parsePositiveCourseId(req.params.courseId);
    if (!courseId) {
      return forwardError(next, res, new BadRequestError("Invalid course ID"));
    }

    const userId = req.user.id;

    const feedback = await CourseFeedback.findOne({ where: { courseId, userId } });

    if (!feedback) {
      return res.json({ exists: false });
    }

    return res.json({
      exists: true,
      feedback: {
        id: feedback.id,
        rating: feedback.rating,
        review: feedback.review,
        createdAt: feedback.createdAt,
        updatedAt: feedback.updatedAt,
      },
    });
  } catch (error) {
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Failed to load your review",
      ),
      error,
    );
  }
};

/* ===========================
   DELETE FEEDBACK
=========================== */
export const deleteFeedback = async (req, res, next) => {
  try {
    const courseId = parsePositiveCourseId(req.params.courseId);
    if (!courseId) {
      return forwardError(next, res, new BadRequestError("Invalid course ID"));
    }

    const userId = req.user.id;

    const feedback = await CourseFeedback.findOne({ where: { courseId, userId } });
    if (!feedback) {
      return forwardError(next, res, new NotFoundError("Review not found"));
    }

    await feedback.destroy();

    // Recompute average after deletion
    const result = await CourseFeedback.findAll({
      where: { courseId },
      attributes: [
        [sequelize.fn("AVG", sequelize.col("rating")), "avgRating"],
        [sequelize.fn("COUNT", sequelize.col("id")), "totalReviews"],
      ],
      raw: true,
    });

    const avgRating = parseFloat(result[0]?.avgRating || 0).toFixed(1);
    await Course.update({ rating: parseFloat(avgRating) || null }, { where: { id: courseId } });

    return res.json({
      message: "Review deleted",
      avgRating,
      totalReviews: parseInt(result[0]?.totalReviews || 0, 10),
    });
  } catch (error) {
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Failed to delete review",
      ),
      error,
    );
  }
};
