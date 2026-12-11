import mongoose from 'mongoose';

const preScreenerSchema = new mongoose.Schema(
  {
    id: String,
    question: String,
    type: String,
    condition: String,
    value: mongoose.Schema.Types.Mixed,
  },
  { _id: false }
);

const questionSchema = new mongoose.Schema(
  {
    id: String,
    surveyId: String,
    type: String,
    question: String,
    options: [String],
    required: Boolean,
  },
  { _id: false }
);

const countryLinkSchema = new mongoose.Schema(
  {
    countryCode: { type: String, required: true, uppercase: true, trim: true },
    link: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const surveySchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    pid: { type: String, default: '', trim: true },
    description: { type: String, required: true },
    link: { type: String },
    countryLinks: { type: [countryLinkSchema], default: [] },
    isExternal: { type: Boolean, required: true },
    pointsReward: { type: Number, required: true },
    timeEstimate: { type: Number, required: true },
    loi: { type: Number },
    incidenceRatio: { type: Number, min: 0, max: 100, default: 100 },
    quota: { type: Number, min: 0, default: 0 },
    status: { type: String, enum: ['active', 'inactive'], required: true },
    visibility: { type: String, enum: ['all', 'vendors_only', 'panelist_only'], default: 'all' },
    assignedPanelists: { type: [String], default: [] },
    strictIpCheck: { type: Boolean, default: true },
    strictUidCheck: { type: Boolean, default: true },
    allowedCountries: { type: [String], default: [] },
    category: { type: String, required: true },
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
    targetPanel: { type: String, default: 'all' },
    targetRole: { type: String, default: '' },
    targetIndustry: { type: String, default: '' },
    targetEmploymentStatus: { type: String, default: '' },
    targetCountry: { type: String, default: '' },
    isNew: { type: Boolean },
    isPopular: { type: Boolean },
    preScreener: { type: [preScreenerSchema], default: [] },
    questions: { type: [questionSchema], default: [] },
    createdBy: { type: String, default: '' },
    createdByName: { type: String, default: '' },
  },
  {
    timestamps: true,
    suppressReservedKeysWarning: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret: any) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const Survey = mongoose.model('Survey', surveySchema);
