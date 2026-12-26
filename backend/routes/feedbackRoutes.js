import express from "express";
import {
  submitFeedback,
  getCourseFeedback,
  getMyFeedback,
  deleteFeedback,
} from "../controllers/feedbackController.js";
import { protect } from "../middleware/authMiddleware.js";
import validate from "../middleware/validate.js";
import {
  courseFeedbackParamsSchema,
  getFeedbackQuerySchema,
  submitFeedbackSchema,
} from "../schemas/courseSchema.js";

const router = express.Router({ mergeParams: true });

// GET paginated reviews & rating summary for a course (public)
router
  .route("/")
  .get(
    validate({ params: courseFeedbackParamsSchema, query: getFeedbackQuerySchema }),
    getCourseFeedback,
  );

// GET current user's review (protected)
router.route("/my").get(protect, validate({ params: courseFeedbackParamsSchema }), getMyFeedback);

// POST / PUT — submit or update own review (protected)
router
  .route("/")
  .post(
    protect,
    validate({ params: courseFeedbackParamsSchema, body: submitFeedbackSchema }),
    submitFeedback,
  )
  .put(
    protect,
    validate({ params: courseFeedbackParamsSchema, body: submitFeedbackSchema }),
    submitFeedback,
  );

// DELETE own review (protected)
router.route("/").delete(protect, validate({ params: courseFeedbackParamsSchema }), deleteFeedback);

export default router;
