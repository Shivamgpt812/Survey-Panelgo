import mongoose from 'mongoose';

export interface ISurveyUidAttempt extends mongoose.Document {
  surveyId: string;
  uid: string;
  source: 'vendor' | 'panel';
  vendorId: string;
  ipAddress: string;
  entryToken: string;
  createdAt: Date;
}

const surveyUidAttemptSchema = new mongoose.Schema<ISurveyUidAttempt>(
  {
    surveyId: { type: String, required: true, trim: true, index: true },
    uid: { type: String, required: true, trim: true },
    source: { type: String, enum: ['vendor', 'panel'], default: 'panel' },
    vendorId: { type: String, default: '', trim: true },
    ipAddress: { type: String, default: '', trim: true },
    entryToken: { type: String, default: '', trim: true },
    createdAt: { type: Date, default: Date.now },
  },
  {
    collection: 'survey_uid_attempts',
  }
);

surveyUidAttemptSchema.index({ surveyId: 1, uid: 1 }, { unique: true });

export const SurveyUidAttempt = mongoose.model<ISurveyUidAttempt>(
  'SurveyUidAttempt',
  surveyUidAttemptSchema
);
