import { z } from "zod";
import { passwordSchema } from "./authSchema.js";

const positiveIntId = (fieldName = "ID") =>
  z
    .union([
      z.string().trim().min(1, `${fieldName} is required`),
      z
        .number()
        .int(`${fieldName} must be an integer`)
        .positive(`${fieldName} must be a positive integer`),
    ])
    .refine(
      (value) => {
        const numericValue = Number(value);
        return Number.isInteger(numericValue) && numericValue > 0;
      },
      { message: `${fieldName} must be a positive integer` },
    )
    .transform((value) => Number(value));

const ALLOWED_ROLES = ["user", "admin", "superadmin"];

export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required").optional(),
    lastName: z.string().trim().min(1, "Last name is required").optional(),
    email: z.string().email("Invalid email format").optional(),
    bio: z
      .string()
      .trim()
      .min(1, "Bio is required")
      .max(500, "Bio must be at most 500 characters")
      .optional(),
    role: z
      .enum(ALLOWED_ROLES, {
        errorMap: () => ({
          message: `Role must be one of: ${ALLOWED_ROLES.join(", ")}`,
        }),
      })
      .optional(),
  })
  .strict({ message: "Unknown fields are not allowed in profile updates" })
  .refine((data) => !("role" in data), {
    message: "Role cannot be changed via profile update",
    path: ["role"],
  });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: passwordSchema,
});
export const purchaseCourseSchema = z.object({
  courseId: positiveIntId("Course ID"),
  // Accepted for backwards compatibility but ignored — the server uses the
  // authoritative course title from the database.
  courseTitle: z.string().optional(),
});

export const courseProgressSchema = z.object({
  courseId: positiveIntId("Course ID"),

  lessonData: z
    .object({
      lessonId: positiveIntId("Lesson ID"),
      data: z.any(),
    })
    .optional(),

  currentLesson: z
    .object({
      lessonId: positiveIntId("Lesson ID"),
      moduleTitle: z.string().trim().optional(),
    })
    .optional(),

  completedLesson: z
    .object({
      lessonId: positiveIntId("Lesson ID"),
      completedAt: z.string().or(z.date()).optional(),
    })
    .optional(),
});

const ALLOWED_EXPLANATION_TYPES = ["simple", "balanced", "detailed", "expert"];
const ALLOWED_LEARNING_STYLES = ["step_by_step", "concept_first", "real_world", "problem_solving"];
const ALLOWED_TEACHING_PACES = ["slow", "moderate", "fast", "adaptive"];
const ALLOWED_EXAMPLE_TYPES = ["real_life", "technical", "visual", "minimal"];
const ALLOWED_FOCUS_AREAS = ["concepts", "practical", "coding", "exams"];
const ALLOWED_THEMES = ["light", "dark", "auto", "system"];
const ALLOWED_LOCALES = ["en", "es", "zh", "hi", "ar", "pt", "fr", "ru", "ja", "de"];

export const learningPreferencesSchema = z
  .object({
    explanation_type: z.enum(ALLOWED_EXPLANATION_TYPES),
    learning_style: z.enum(ALLOWED_LEARNING_STYLES),
    teaching_pace: z.enum(ALLOWED_TEACHING_PACES),
    example_type: z.enum(ALLOWED_EXAMPLE_TYPES),
    focus_area: z.enum(ALLOWED_FOCUS_AREAS),
  })
  .strict({ message: "Unknown fields are not allowed in preferences" });

export const updateSettingsSchema = z
  .object({
    notifications: z
      .object({
        email: z.boolean().optional(),
        push: z.boolean().optional(),
        emailNotifications: z.boolean().optional(),
        pushNotifications: z.boolean().optional(),
        courseUpdates: z.boolean().optional(),
        discussionReplies: z.boolean().optional(),
      })
      .strict()
      .optional(),
    security: z
      .object({
        twoFactor: z.boolean().optional(),
        twoFactorAuth: z.boolean().optional(),
        loginAlerts: z.boolean().optional(),
      })
      .strict()
      .optional(),
    appearance: z
      .object({
        theme: z.enum(ALLOWED_THEMES).optional(),
        language: z.enum(ALLOWED_LOCALES).optional(),
      })
      .strict()
      .optional(),
  })
  .strict({ message: "Unknown fields are not allowed in settings" });

export const unifiedPreferencesSchema = z
  .object({
    learning: learningPreferencesSchema.partial().optional(),
    settings: updateSettingsSchema.optional(),
  })
  .strict({ message: "Unknown fields are not allowed in unified preferences" })
  .refine((data) => Boolean(data.learning || data.settings), {
    message: "At least one preference section must be provided",
  });

export const resetPreferencesSchema = z
  .object({
    scope: z.enum(["all", "learning", "notifications", "appearance", "language"]).optional(),
  })
  .strict();

export const removeCourseSchema = z.object({
  courseId: positiveIntId("Course ID"),
});
