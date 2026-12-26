import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import validate from "../middleware/validate.js";
import {
  unifiedPreferencesSchema,
  resetPreferencesSchema,
} from "../schemas/userSchema.js";
import {
  getPreferences,
  createPreferences,
  updatePreferences,
  getUnifiedPreferences,
  updateUnifiedPreferences,
  resetPreferences,
} from "../controllers/preferenceController.js";

const router = express.Router();

router
  .route("/")
  .get(protect, getPreferences)
  .post(protect, createPreferences)
  .put(protect, updatePreferences);

router
  .route("/unified")
  .get(protect, getUnifiedPreferences)
  .put(protect, validate(unifiedPreferencesSchema), updateUnifiedPreferences);

router.post("/reset", protect, validate(resetPreferencesSchema), resetPreferences);

export default router;
