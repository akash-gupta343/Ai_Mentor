import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/db.js";

export const PREFERENCE_OPTIONS = {
  explanation_type: ["simple", "balanced", "detailed", "expert"],
  learning_style: ["step_by_step", "concept_first", "real_world", "problem_solving"],
  teaching_pace: ["slow", "moderate", "fast", "adaptive"],
  example_type: ["real_life", "technical", "visual", "minimal"],
  focus_area: ["concepts", "practical", "coding", "exams"],
};

export const SUPPORTED_THEMES = ["light", "dark", "auto"];

export const SUPPORTED_LOCALES = ["en", "es", "zh", "hi", "ar", "pt", "fr", "ru", "ja", "de"];

export const DEFAULT_PREFERENCES = {
  explanation_type: "balanced",
  learning_style: "step_by_step",
  teaching_pace: "moderate",
  example_type: "real_life",
  focus_area: "concepts",
};

export const DEFAULT_USER_SETTINGS = {
  notifications: {
    emailNotifications: true,
    pushNotifications: true,
    courseUpdates: true,
    discussionReplies: true,
  },
  security: {
    twoFactorAuth: false,
    loginAlerts: true,
  },
  appearance: {
    theme: "auto",
    language: "en",
  },
};

class Preference extends Model {}

Preference.init(
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
    },
    explanation_type: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { isIn: [PREFERENCE_OPTIONS.explanation_type] },
    },
    learning_style: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { isIn: [PREFERENCE_OPTIONS.learning_style] },
    },
    teaching_pace: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { isIn: [PREFERENCE_OPTIONS.teaching_pace] },
    },
    example_type: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { isIn: [PREFERENCE_OPTIONS.example_type] },
    },
    focus_area: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { isIn: [PREFERENCE_OPTIONS.focus_area] },
    },
  },
  {
    sequelize,
    modelName: "Preference",
    tableName: "Preferences",
    timestamps: true,
  },
);

export default Preference;
