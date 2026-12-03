import mongoose from 'mongoose';

export interface ISurveyIpAttempt extends mongoose.Document {
  surveyId: string;
  ipAddress: string;
  source: 'vendor' | 'panel';
  vendorId: string;
  uid: string;
  entryToken: string;
  createdAt: Date;
}

const surveyIpAttemptSchema = new mongoose.Schema<ISurveyIpAttempt>(
  {
    surveyId: { type: String, required: true, trim: true, index: true },
    ipAddress: { type: String, required: true, trim: true },
    source: { type: String, enum: ['vendor', 'panel'], default: 'panel' },
    vendorId: { type: String, default: '', trim: true },
    uid: { type: String, default: '', trim: true },
    entryToken: { type: String, default: '', trim: true },
    createdAt: { type: Date, default: Date.now },
  },
  {
    collection: 'survey_ip_attempts',
  }
);

surveyIpAttemptSchema.index({ surveyId: 1, ipAddress: 1 }, { unique: true });

export const SurveyIpAttempt = mongoose.model<ISurveyIpAttempt>(
  'SurveyIpAttempt',
  surveyIpAttemptSchema
);
