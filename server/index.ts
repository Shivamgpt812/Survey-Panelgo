import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import path from 'path';
import crypto from 'crypto';
import { connectDb } from './db.js';
import { signToken } from './lib/auth.js';
import { getClientIp } from './lib/clientIp.js';
import { resolveCountryCode, normalizeCountryCodes, normalizeCountryLinks } from './lib/geoIp.js';
import {
  isPlaceholderToken,
  extractPidFromSurveyDoc,
  buildVendorRedirectUrl,
} from './lib/vendorRedirect.js';
import { User } from './models/User.js';
import { Survey } from './models/Survey.js';
import { Category } from './models/Category.js';
import { Reward } from './models/Reward.js';
import { Vendor } from './models/Vendor.js';
import { Response } from './models/Response.js';
import { ActivityLog } from './models/ActivityLog.js';
import { SurveyTracking } from './models/SurveyTracking.js';
import { SurveyRedirectLogs } from './models/SurveyRedirectLogs.js';
import { SurveySession } from './models/SurveySession.js';
import { SurveyIpAttempt } from './models/SurveyIpAttempt.js';
import { SurveyUidAttempt } from './models/SurveyUidAttempt.js';
import { OtpVerification } from './models/OtpVerification.js';
import { sendOtpEmail, sendPasswordResetEmail } from './lib/mailer.js';
import { preScreenerTemplates } from './preScreenerTemplates.js';
import { REDIRECT_URLS, getStatusText, isValidStatus } from './config/redirectConfig.js';
import vendorLiteRoutes from './vendor-lite/routes.js';
import externalRouter, { loadSurveys, ridToTokenMap } from './externalCreate.js';
import {
  optionalAuth,
  requireAuth,
  requireAdmin,
  requireAdminOrSubAdmin,
  type AuthedRequest,
} from './middleware/optionalAuth.js';
import { OAuth2Client } from 'google-auth-library';

const app = express();
app.set('trust proxy', true);
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:4173',
  'https://surveypanelgo.com',
  'https://www.surveypanelgo.com'
];
app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (
      allowedOrigins.includes(origin) ||
      /^https?:\/\/localhost(:\d+)?$/i.test(origin) ||
      /^https:\/\/([a-z0-9-]+\.)*surveypanelgo\.com$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(origin)
    ) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
}));
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.send('Backend running');
});

// Vendor-lite routes
app.use('/vendor-lite', vendorLiteRoutes);

// External survey routes (isolated: POST /external/create, GET /external/router)
app.use('/', externalRouter);
console.log('✅ External routes mounted successfully');

function userJson(u: InstanceType<typeof User>) {
  return u.toJSON() as Record<string, unknown>;
}

async function syncUserPointsAndCompletions(userDoc: InstanceType<typeof User>) {
  try {
    const userId = userDoc._id.toString();
    const completedResponses = await Response.find({
      userId,
      status: 'complete',
    });

    if (completedResponses.length > 0) {
      let earnedPoints = 0;
      for (const resp of completedResponses) {
        if (resp.surveyId && mongoose.isValidObjectId(resp.surveyId)) {
          const s = await Survey.findById(resp.surveyId);
          if (s && typeof s.pointsReward === 'number') {
            earnedPoints += s.pointsReward;
          } else {
            earnedPoints += 500;
          }
        } else {
          earnedPoints += 500;
        }
      }

      const totalRedeemed = userDoc.rewardsRedeemed || 0;
      const expectedPoints = Math.max(0, earnedPoints - totalRedeemed);

      let changed = false;
      if ((userDoc.surveysCompleted || 0) < completedResponses.length) {
        userDoc.surveysCompleted = completedResponses.length;
        changed = true;
      }
      if ((userDoc.points || 0) < expectedPoints) {
        userDoc.points = expectedPoints;
        changed = true;
      }

      if (changed) {
        await userDoc.save();
        console.log(`🔄 Synced points for ${userDoc.name}: ${userDoc.points} pts (${userDoc.surveysCompleted} completed)`);
      }
    }
  } catch (err) {
    console.error('Error syncing user points:', err);
  }
  return userDoc;
}

// ---------- Auth ----------
app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, phone, password } = req.body as {
      name?: string;
      email?: string;
      phone?: string;
      password?: string;
    };
    if (!name?.trim() || !email?.trim() || !password) {
      res.status(400).json({ error: 'Name, email, and password are required' });
      return;
    }
    const em = email.toLowerCase().trim();
    const exists = await User.findOne({ email: em });
    if (exists) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }
    const passwordHash = bcrypt.hashSync(password, 12);
    const user = await User.create({
      name: name.trim(),
      email: em,
      phone: (phone || '').trim(),
      passwordHash,
      role: 'user',
      points: 0,
      surveysCompleted: 0,
      memberSince: new Date().toISOString().slice(0, 10),
    });
    const token = signToken(user._id.toString(), String(user.role));
    res.status(201).json({ token, user: userJson(user) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email?.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }
    let user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    if (user.isActive === false) {
      res.status(403).json({ error: 'Account is deactivated. Please contact the administrator.' });
      return;
    }

    // STRICT ISOLATION: Panelists cannot log in via the normal /auth portal
    if (
      user.role !== 'admin' &&
      user.role !== 'subadmin' &&
      user.role !== 'panelist' &&
      user.panelType &&
      ['b2b', 'b2c', 'patients-carers', 'healthcare-professionals'].includes(user.panelType)
    ) {
      const panelName = panelDisplayNames[user.panelType] || `${user.panelType.toUpperCase()} Panel`;
      res.status(403).json({
        error: `This account is registered under the ${panelName}. You cannot log in through the main portal. Please log in at /panels/${user.panelType}/login`,
        panelType: user.panelType,
      });
      return;
    }

    user = await syncUserPointsAndCompletions(user);

    const token = signToken(user._id.toString(), String(user.role));
    await ActivityLog.create({
      message: `${user.name} logged in`,
      type: 'info',
    });
    res.json({ token, user: userJson(user) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Login failed' });
  }
});

app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
  try {
    let u = await User.findById(req.user!._id);
    if (!u) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    u = await syncUserPointsAndCompletions(u);
    res.json({ user: userJson(u) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load user' });
  }
});

// ---------- Panel Authentication & OTP ----------
const panelDisplayNames: Record<string, string> = {
  b2b: 'B2B Panel',
  b2c: 'B2C Panel',
  'patients-carers': 'Patients & Carers Panel',
  'healthcare-professionals': 'Healthcare Professionals Panel',
};

// 1. Send OTP via Gmail SMTP
app.post('/api/panel-auth/send-otp', async (req, res) => {
  try {
    const { email, panelType } = req.body as { email?: string; panelType?: string };
    if (!email?.trim()) {
      res.status(400).json({ error: 'Email is required' });
      return;
    }

    const em = email.toLowerCase().trim();
    const existingUser = await User.findOne({ email: em });
    if (existingUser) {
      if (
        existingUser.panelType &&
        ['b2b', 'b2c', 'patients-carers', 'healthcare-professionals'].includes(existingUser.panelType)
      ) {
        const existingPanelName = panelDisplayNames[existingUser.panelType] || existingUser.panelType;
        if (existingUser.panelType !== panelType) {
          res.status(409).json({
            error: `An account with this email is already registered under the ${existingPanelName}. Please sign in at /panels/${existingUser.panelType}/login.`,
          });
          return;
        }
      }
      res.status(409).json({ error: 'An account with this email already exists. Please sign in instead.' });
      return;
    }

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Upsert OTP record
    await OtpVerification.deleteMany({ email: em });
    await OtpVerification.create({ email: em, otp, expiresAt });

    const panelName = panelDisplayNames[panelType || ''] || 'Survey Panel Go';
    const sent = await sendOtpEmail(em, otp, panelName);

    if (!sent) {
      res.status(500).json({ error: 'Failed to send OTP email. Please verify your email address and try again.' });
      return;
    }

    res.json({ success: true, message: `Verification code sent to ${em}` });
  } catch (e) {
    console.error('Error in send-otp:', e);
    res.status(500).json({ error: 'Server error sending verification code' });
  }
});

// 2. Verify OTP and Register Panel User
app.post('/api/panel-auth/verify-and-register', async (req, res) => {
  try {
    const { name, email, phone, password, panelType, otp } = req.body as {
      name?: string;
      email?: string;
      phone?: string;
      password?: string;
      panelType?: string;
      otp?: string;
    };

    if (!name?.trim() || !email?.trim() || !password || !otp?.trim()) {
      res.status(400).json({ error: 'Name, email, password, and OTP are required' });
      return;
    }

    const em = email.toLowerCase().trim();

    // Verify OTP record
    const otpRecord = await OtpVerification.findOne({ email: em, otp: otp.trim() });
    if (!otpRecord) {
      res.status(400).json({ error: 'Invalid or expired verification code' });
      return;
    }

    if (new Date() > otpRecord.expiresAt) {
      await OtpVerification.deleteOne({ _id: otpRecord._id });
      res.status(400).json({ error: 'Verification code has expired. Please request a new one.' });
      return;
    }

    // Clean up used OTP
    await OtpVerification.deleteOne({ _id: otpRecord._id });

    // Check if user already exists
    const existing = await User.findOne({ email: em });
    if (existing) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }

    const passwordHash = bcrypt.hashSync(password, 12);
    const user = await User.create({
      name: name.trim(),
      email: em,
      phone: (phone || '').trim(),
      passwordHash,
      role: 'user',
      points: 0,
      surveysCompleted: 0,
      memberSince: new Date().toISOString().slice(0, 10),
      panelType: panelType || 'general',
      isVerified: true,
      onboardingCompleted: false,
    });

    const token = signToken(user._id.toString(), String(user.role));

    await ActivityLog.create({
      message: `New panelist ${user.name} registered for ${panelDisplayNames[panelType || ''] || 'Panel'}`,
      type: 'info',
    });

    res.status(201).json({
      token,
      user: userJson(user),
      needsOnboarding: true,
      message: 'Account created successfully. Please complete your profile.'
    });
  } catch (e) {
    console.error('Error in verify-and-register:', e);
    res.status(500).json({ error: 'Registration failed' });
  }
});

// 3. Panel Login
app.post('/api/panel-auth/login', async (req, res) => {
  try {
    const { email, password, panelType } = req.body as {
      email?: string;
      password?: string;
      panelType?: string;
    };

    if (!email?.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    let user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    if (user.isActive === false) {
      res.status(403).json({ error: 'Account is deactivated. Please contact the administrator.' });
      return;
    }

    // STRICT PANEL MATCHING (Accounts must match the specific panel portal, unless Admin or Sub-Admin)
    const validPanels = ['b2b', 'b2c', 'patients-carers', 'healthcare-professionals'];
    const requestedPanel = panelType?.toLowerCase().trim();
    const userPanel = user.panelType?.toLowerCase().trim();

    if (user.role === 'admin' || user.role === 'subadmin' || user.role === 'panelist') {
      // Admins, Sub-Admins & Panelists can log in from ANY portal and are routed to their dashboard!
    } else if (userPanel && validPanels.includes(userPanel)) {
      if (requestedPanel && userPanel !== requestedPanel) {
        const userPanelName = panelDisplayNames[userPanel] || userPanel.toUpperCase();
        const requestedPanelName = panelDisplayNames[requestedPanel] || requestedPanel.toUpperCase();
        res.status(403).json({
          error: `Access Denied: This account is registered exclusively under the ${userPanelName}. You cannot log in through the ${requestedPanelName} portal. Please sign in at /panels/${userPanel}/login.`,
          correctPanel: userPanel,
        });
        return;
      }
    } else {
      // User has no specific panel or is a general portal user
      if (requestedPanel && validPanels.includes(requestedPanel)) {
        const requestedPanelName = panelDisplayNames[requestedPanel] || requestedPanel.toUpperCase();
        res.status(403).json({
          error: `This account was not created for the ${requestedPanelName}. Please sign up for this panel or log in through the main portal.`,
        });
        return;
      }
    }

    user = await syncUserPointsAndCompletions(user);

    const token = signToken(user._id.toString(), String(user.role));

    await ActivityLog.create({
      message: `${user.name} logged into ${panelDisplayNames[panelType || user.panelType || ''] || 'Panel'}`,
      type: 'info',
    });

    res.json({
      token,
      user: userJson(user),
      needsOnboarding: !user.onboardingCompleted,
    });
  } catch (e) {
    console.error('Error in panel login:', e);
    res.status(500).json({ error: 'Login failed' });
  }
});

// 4. Send Password Reset OTP via Gmail SMTP
app.post(['/api/auth/forgot-password/send-otp', '/api/panel-auth/forgot-password/send-otp'], async (req, res) => {
  try {
    const { email, panelType } = req.body as { email?: string; panelType?: string };
    if (!email?.trim()) {
      res.status(400).json({ error: 'Email is required' });
      return;
    }

    const em = email.toLowerCase().trim();
    const existingUser = await User.findOne({ email: em });
    if (!existingUser) {
      res.status(404).json({ error: 'No registered account found with this email address. Please check your email or sign up.' });
      return;
    }

    // Generate 6-digit numeric OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Upsert OTP record
    await OtpVerification.deleteMany({ email: em });
    await OtpVerification.create({ email: em, otp, expiresAt });

    const panelName = panelDisplayNames[panelType || existingUser.panelType || ''] || 'Survey Panel Go';
    const sent = await sendPasswordResetEmail(em, otp, panelName);

    if (!sent) {
      res.status(500).json({ error: 'Failed to send password reset code. Please verify your email and try again.' });
      return;
    }

    await ActivityLog.create({
      message: `Password reset code requested for ${em}`,
      type: 'info',
    });

    res.json({ success: true, message: `Password reset verification code sent to ${em}` });
  } catch (e) {
    console.error('Error in forgot-password/send-otp:', e);
    res.status(500).json({ error: 'Server error sending verification code' });
  }
});

// 5. Verify Reset OTP and Update Password in Database
app.post(['/api/auth/forgot-password/verify-and-reset', '/api/panel-auth/forgot-password/verify-and-reset'], async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body as {
      email?: string;
      otp?: string;
      newPassword?: string;
    };

    if (!email?.trim() || !otp?.trim() || !newPassword) {
      res.status(400).json({ error: 'Email, verification code, and new password are required' });
      return;
    }

    if (newPassword.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long' });
      return;
    }

    const em = email.toLowerCase().trim();

    // Verify OTP record
    const otpRecord = await OtpVerification.findOne({ email: em, otp: otp.trim() });
    if (!otpRecord) {
      res.status(400).json({ error: 'Invalid or incorrect verification code. Please check and try again.' });
      return;
    }

    if (new Date() > otpRecord.expiresAt) {
      await OtpVerification.deleteOne({ _id: otpRecord._id });
      res.status(400).json({ error: 'Verification code has expired. Please request a new one.' });
      return;
    }

    const user = await User.findOne({ email: em });
    if (!user) {
      res.status(404).json({ error: 'User account not found' });
      return;
    }

    // Hash new password and save to database
    const passwordHash = bcrypt.hashSync(newPassword, 12);
    user.passwordHash = passwordHash;
    await user.save();

    // Clean up used OTP
    await OtpVerification.deleteOne({ _id: otpRecord._id });

    await ActivityLog.create({
      message: `${user.name} successfully reset their password`,
      type: 'info',
    });

    res.json({ success: true, message: 'Password reset successfully! You can now sign in with your new password.' });
  } catch (e) {
    console.error('Error in forgot-password/verify-and-reset:', e);
    res.status(500).json({ error: 'Server error resetting password' });
  }
});

// 4. Complete Onboarding Profile Form
app.post('/api/panel-auth/complete-profile', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const {
      employmentStatus,
      industry,
      roleTitle,
      department,
      country,
      revenue,
      area,
      city,
      pincode,
    } = req.body as {
      employmentStatus?: string;
      industry?: string;
      roleTitle?: string;
      department?: string;
      country?: string;
      revenue?: string;
      area?: string;
      city?: string;
      pincode?: string;
    };

    if (!country?.trim() || !employmentStatus?.trim()) {
      res.status(400).json({ error: 'Country and employment status are required' });
      return;
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user!._id,
      {
        $set: {
          employmentStatus: employmentStatus?.trim() || '',
          industry: industry?.trim() || '',
          roleTitle: roleTitle?.trim() || '',
          department: department?.trim() || '',
          country: country?.trim() || '',
          revenue: revenue?.trim() || '',
          area: area?.trim() || '',
          city: city?.trim() || '',
          pincode: pincode?.trim() || '',
          onboardingCompleted: true,
          isVerified: true,
        },
      },
      { new: true }
    );

    if (!updatedUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    await ActivityLog.create({
      message: `${updatedUser.name} completed their panel onboarding profile`,
      type: 'info',
    });

    res.json({
      success: true,
      user: userJson(updatedUser),
      message: 'Profile completed successfully!',
    });
  } catch (e) {
    console.error('Error in complete-profile:', e);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// 5. Get current panel user profile
app.get('/api/panel-auth/me', requireAuth, async (req: AuthedRequest, res) => {
  try {
    let u = await User.findById(req.user!._id);
    if (!u) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    u = await syncUserPointsAndCompletions(u);
    res.json({ user: userJson(u) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load panel profile' });
  }
});


// ---------- Google OAuth ----------
const googleClient = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_CALLBACK_URL
);

app.post('/api/auth/google', async (req, res) => {
  try {
    console.log('Google auth request received:', req.body);
    const { token } = req.body;
    if (!token) {
      console.log('No token provided in request');
      return res.status(400).json({ error: 'Google ID token is required' });
    }

    console.log('Verifying Google ID token...');
    // Verify ID token directly (no code exchange needed)
    const ticket = await googleClient.verifyIdToken({
      idToken: token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    console.log('Google token payload:', payload);
    
    if (!payload || !payload.email) {
      console.log('Invalid payload or missing email');
      return res.status(400).json({ error: 'Invalid Google token' });
    }

    console.log('Looking for user with email:', payload.email);
    // Check if user exists
    let user = await User.findOne({ email: payload.email });
    
    if (!user) {
      console.log('Creating new user for:', payload.email);
      // Create new user
      user = await User.create({
        name: payload.name || payload.email.split('@')[0],
        email: payload.email,
        passwordHash: 'google-oauth-user', // Placeholder for Google users
        role: 'user',
        memberSince: new Date().toISOString().split('T')[0], // YYYY-MM-DD format
        createdAt: new Date(),
      });
    } else {
      console.log('Found existing user:', user.email);
    }

    console.log('Generating JWT token for user:', user._id);
    // Generate JWT token
    const jwtToken = signToken(String(user._id), user.role);
    
    console.log('Google authentication successful for:', payload.email);
    res.json({ 
      token: jwtToken, 
      user: userJson(user) 
    });
  } catch (e) {
    console.error('Google auth error details:', e);
    res.status(500).json({ error: 'Google authentication failed' });
  }
});

// ---------- Users (admin: all accounts with full details) ----------
app.get('/api/users', requireAdmin, async (_req, res) => {
  try {
    const list = await User.find().sort({ createdAt: -1 }).lean();
    res.json({
      users: list.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email,
        role: u.role || 'user',
        panelType: u.panelType || 'general',
        points: u.points || 0,
        surveysCompleted: u.surveysCompleted || 0,
        memberSince: u.memberSince || '',
        onboardingCompleted: Boolean(u.onboardingCompleted),
        employmentStatus: u.employmentStatus || '',
        industry: u.industry || '',
        roleTitle: u.roleTitle || '',
        department: u.department || '',
        country: u.country || '',
        revenue: u.revenue || '',
        area: u.area || '',
        city: u.city || '',
        pincode: u.pincode || '',
        rewardsRedeemed: u.rewardsRedeemed || 0,
        lastRedemption: u.lastRedemption || '',
        createdAt: u.createdAt,
      })),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load users' });
  }
});

// ---------- Pre-screener templates (building blocks, not seed data) ----------
app.get('/api/pre-screener-templates', (_req, res) => {
  res.json({ templates: preScreenerTemplates });
});

// ---------- Survey Categories ----------
const DEFAULT_SURVEY_CATEGORIES = [
  'Technology',
  'Food & Beverage',
  'Entertainment',
  'Health & Fitness',
  'Travel',
  'Finance',
  'Other',
];

async function getMergedSurveyCategories(): Promise<Array<{ id?: string; name: string; isCustom: boolean }>> {
  const [dbCats, distinctSurveyCats] = await Promise.all([
    Category.find().sort({ createdAt: 1 }).lean(),
    Survey.distinct('category'),
  ]);

  const seen = new Set<string>();
  const merged: Array<{ id?: string; name: string; isCustom: boolean }> = [];

  for (const name of DEFAULT_SURVEY_CATEGORIES) {
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push({ name, isCustom: false });
    }
  }

  for (const cat of dbCats as any[]) {
    const name = String(cat.name || '').trim();
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      merged.push({ id: String(cat._id), name, isCustom: true });
    }
  }

  for (const raw of distinctSurveyCats) {
    const name = String(raw || '').trim();
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      merged.push({ name, isCustom: true });
    }
  }

  return merged;
}

async function ensureCategorySaved(rawName: unknown, createdBy = ''): Promise<string> {
  const name = String(rawName || '').trim();
  if (!name) return '';
  const normalizedName = name.toLowerCase();

  const builtinMatch = DEFAULT_SURVEY_CATEGORIES.find((c) => c.toLowerCase() === normalizedName);
  if (builtinMatch) return builtinMatch;

  const existing = await Category.findOne({ normalizedName });
  if (existing) return existing.name;

  const created = await Category.findOneAndUpdate(
    { normalizedName },
    { $setOnInsert: { name, normalizedName, createdBy } },
    { upsert: true, new: true }
  );
  return created.name;
}

app.get('/api/categories', async (_req, res) => {
  try {
    const categories = await getMergedSurveyCategories();
    res.json({ categories });
  } catch (e) {
    console.error('Failed to load categories:', e);
    res.status(500).json({ error: 'Failed to load categories' });
  }
});

app.post('/api/categories', requireAdminOrSubAdmin, async (req: AuthedRequest, res) => {
  try {
    const rawName = String(req.body?.name || '').trim();
    if (rawName.length < 2 || rawName.length > 60) {
      res.status(400).json({ error: 'Category name must be between 2 and 60 characters.' });
      return;
    }

    const normalizedName = rawName.toLowerCase();
    const builtinMatch = DEFAULT_SURVEY_CATEGORIES.find((c) => c.toLowerCase() === normalizedName);
    if (builtinMatch) {
      const categories = await getMergedSurveyCategories();
      res.json({ category: { name: builtinMatch, isCustom: false }, categories });
      return;
    }

    const existing = await Category.findOne({ normalizedName });
    if (existing) {
      const categories = await getMergedSurveyCategories();
      res.json({ category: { id: existing._id.toString(), name: existing.name, isCustom: true }, categories });
      return;
    }

    const created = await Category.create({
      name: rawName,
      normalizedName,
      createdBy: req.user?._id?.toString() || '',
    });

    await ActivityLog.create({
      message: `New survey category added: ${created.name}`,
      type: 'info',
    });

    const categories = await getMergedSurveyCategories();
    res.status(201).json({
      category: { id: created._id.toString(), name: created.name, isCustom: true },
      categories,
    });
  } catch (e) {
    console.error('Failed to create category:', e);
    res.status(500).json({ error: 'Failed to save category' });
  }
});

// ---------- Surveys ----------
function normalizeStringIds(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(new Set(input.map((v) => String(v || '').trim()).filter(Boolean)));
}

function isPanelistAssignedToSurvey(survey: any, panelistId: string): boolean {
  if (survey.visibility !== 'panelist_only') return false;
  const assigned = Array.isArray(survey.assignedPanelists)
    ? survey.assignedPanelists.map((id: any) => String(id).trim()).filter(Boolean)
    : [];
  return assigned.length === 0 || assigned.includes(panelistId);
}

function resolveTargetSurveyLink(survey: any, countryCode: string): string {
  const code = String(countryCode || '').trim().toUpperCase();
  const links = Array.isArray(survey?.countryLinks) ? survey.countryLinks : [];
  if (code && links.length > 0) {
    const match = links.find(
      (item: any) => String(item?.countryCode || '').trim().toUpperCase() === code && String(item?.link || '').trim()
    );
    if (match) {
      return String(match.link).trim();
    }
  }
  return String(survey?.link || '').trim();
}

function enrichSurveyPayload(surveyDoc: any, overrides: Record<string, unknown> = {}) {
  const json = typeof surveyDoc?.toJSON === 'function' ? surveyDoc.toJSON() : { ...surveyDoc };
  const sid = String(json.id || json._id || '');
  return {
    ...json,
    pid: extractPidFromSurveyDoc(surveyDoc, sid),
    loi: typeof json.loi === 'number' && json.loi > 0 ? json.loi : json.timeEstimate,
    incidenceRatio: typeof json.incidenceRatio === 'number' ? json.incidenceRatio : 100,
    quota: typeof json.quota === 'number' ? json.quota : 0,
    ...overrides,
  };
}

async function getSurveyCompleteCount(survey: any): Promise<number> {
  const sid = String(survey?._id || survey?.id || '');
  if (!sid) return 0;
  if (survey.isExternal) {
    const resolvedPid = extractPidFromSurveyDoc(survey, sid);
    const orFilters: Record<string, unknown>[] = [{ surveyId: sid }];
    if (resolvedPid && resolvedPid !== sid) {
      orFilters.push({ pid: resolvedPid });
    }
    return SurveyRedirectLogs.countDocuments({ $or: orFilters, status: 1 });
  }
  return Response.countDocuments({ surveyId: sid, status: 'complete' });
}

app.get('/api/surveys', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const role = req.user?.role;
    if (role === 'admin') {
      const list = await Survey.find().sort({ createdAt: -1 });
      res.json({ surveys: list.map((s) => enrichSurveyPayload(s)) });
      return;
    }
    if (role === 'subadmin') {
      const list = await Survey.find({ visibility: { $ne: 'panelist_only' } }).sort({ createdAt: -1 });
      res.json({ surveys: list.map((s) => enrichSurveyPayload(s)) });
      return;
    }
    if (role === 'panelist') {
      const pid = req.user!._id.toString();
      const list = await Survey.find({
        status: 'active',
        visibility: 'panelist_only',
        $or: [
          { assignedPanelists: { $exists: false } },
          { assignedPanelists: { $size: 0 } },
          { assignedPanelists: pid },
        ],
      }).sort({ createdAt: -1 });
      res.json({ surveys: list.map((s) => enrichSurveyPayload(s, { pointsReward: 0 })) });
      return;
    }
    const list = await Survey.find({
      status: 'active',
      visibility: { $nin: ['vendors_only', 'panelist_only'] },
    }).sort({ createdAt: -1 });
    res.json({ surveys: list.map((s) => enrichSurveyPayload(s)) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load surveys' });
  }
});

app.get('/api/surveys/:id', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    const survey = await Survey.findById(id);
    if (!survey) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    const role = req.user?.role;
    const isManager = role === 'admin' || role === 'subadmin';
    if (survey.status !== 'active' && !isManager) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    const panelistParam = String(req.query.panelist || req.query.panelistId || '').trim();
    let validPanelistFromParam = false;
    if (panelistParam && mongoose.isValidObjectId(panelistParam)) {
      const pUser = await User.findOne({ _id: panelistParam, role: 'panelist', isActive: { $ne: false } }).select('_id');
      validPanelistFromParam = Boolean(pUser && isPanelistAssignedToSurvey(survey, panelistParam));
    }

    if (survey.visibility === 'panelist_only') {
      const canPanelistAccess =
        role === 'admin' ||
        (role === 'panelist' && isPanelistAssignedToSurvey(survey, req.user!._id.toString())) ||
        validPanelistFromParam;
      if (!canPanelistAccess) {
        res.status(404).json({ error: 'Survey not found' });
        return;
      }
      const hidePoints = role === 'panelist' || validPanelistFromParam;
      res.json({ survey: enrichSurveyPayload(survey, hidePoints ? { pointsReward: 0 } : {}) });
      return;
    }
    const vendorParam = String(req.query.vendor || req.query.vendorId || '').trim();
    const hasValidVendorParam = Boolean(vendorParam && mongoose.isValidObjectId(vendorParam));
    if (survey.visibility === 'vendors_only' && !isManager && !hasValidVendorParam) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    res.json({ survey: enrichSurveyPayload(survey, validPanelistFromParam ? { pointsReward: 0 } : {}) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load survey' });
  }
});

app.post('/api/surveys', requireAdminOrSubAdmin, async (req: AuthedRequest, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const creatorId = req.user?._id?.toString() || '';
    const creatorName = (req.user?.name || req.user?.email || '').trim();
    const visibility = String(body.visibility || 'all');
    const savedCategory = await ensureCategorySaved(body.category, creatorId);
    const loiVal = Number(body.loi ?? body.timeEstimate ?? 5) || 5;
    const irVal = Math.max(0, Math.min(100, Number(body.incidenceRatio ?? 100)));
    const quotaVal = Math.max(0, Number(body.quota ?? 0));
    const doc = await Survey.create({
      ...body,
      pid: String(body.pid || '').trim(),
      ...(savedCategory ? { category: savedCategory } : {}),
      timeEstimate: loiVal,
      loi: loiVal,
      incidenceRatio: Number.isFinite(irVal) ? irVal : 100,
      quota: Number.isFinite(quotaVal) ? quotaVal : 0,
      pointsReward:
        visibility === 'vendors_only' || visibility === 'panelist_only'
          ? 0
          : Number(body.pointsReward || 0),
      assignedPanelists: normalizeStringIds(body.assignedPanelists),
      allowedCountries: normalizeCountryCodes(body.allowedCountries),
      countryLinks: normalizeCountryLinks(body.countryLinks),
      createdBy: creatorId,
      createdByName: creatorName,
    });
    const sid = doc._id.toString();
    if (doc.questions?.length) {
      doc.questions = doc.questions.map((q: any) => ({
        ...q,
        surveyId: sid,
      })) as typeof doc.questions;
      await doc.save();
    }
    await ActivityLog.create({
      message: `New survey created: ${doc.title}${creatorName ? ` (by ${creatorName})` : ''}`,
      type: 'info',
    });
    res.status(201).json({ survey: enrichSurveyPayload(doc) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to create survey' });
  }
});

app.patch('/api/surveys/:id', requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    const update = { ...(req.body || {}) } as Record<string, unknown>;
    if ('allowedCountries' in update) {
      update.allowedCountries = normalizeCountryCodes(update.allowedCountries);
    }
    if ('countryLinks' in update) {
      update.countryLinks = normalizeCountryLinks(update.countryLinks);
    }
    if ('pid' in update) {
      update.pid = String(update.pid || '').trim();
    }
    if ('category' in update) {
      const savedCat = await ensureCategorySaved(update.category, req.user?._id?.toString() || '');
      if (savedCat) update.category = savedCat;
    }
    if ('loi' in update || 'timeEstimate' in update) {
      const loiVal = Number(update.loi ?? update.timeEstimate);
      if (Number.isFinite(loiVal) && loiVal > 0) {
        update.loi = loiVal;
        update.timeEstimate = loiVal;
      }
    }
    if ('incidenceRatio' in update) {
      const irVal = Number(update.incidenceRatio);
      if (Number.isFinite(irVal)) {
        update.incidenceRatio = Math.max(0, Math.min(100, irVal));
      }
    }
    if ('quota' in update) {
      const quotaVal = Number(update.quota);
      if (Number.isFinite(quotaVal)) {
        update.quota = Math.max(0, quotaVal);
      }
    }
    if ('assignedPanelists' in update) {
      update.assignedPanelists = normalizeStringIds(update.assignedPanelists);
    }
    if (update.visibility === 'vendors_only' || update.visibility === 'panelist_only') {
      update.pointsReward = 0;
    }
    const survey = await Survey.findByIdAndUpdate(id, update, { new: true });
    if (!survey) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    await ActivityLog.create({
      message: `Survey updated: ${survey.title}`,
      type: 'info',
    });
    res.json({ survey: enrichSurveyPayload(survey) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to update survey' });
  }
});

app.delete('/api/surveys/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const survey = await Survey.findByIdAndDelete(id);
    if (!survey) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    await ActivityLog.create({
      message: `Survey deleted: ${survey.title}`,
      type: 'warning',
    });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to delete survey' });
  }
});

async function sendBlockedEntryResponse(
  req: AuthedRequest,
  res: express.Response,
  opts: {
    survey: any;
    clientIp: string;
    cleanVendorId: string;
    cleanPanelistId?: string;
    effectiveUid: string;
    rawPid: string;
    activityMessage: string;
    blockedReason: 'country' | 'duplicate_ip' | 'duplicate_uid' | 'quota_full';
    statusCode: 2 | 3 | 4;
    statusText: 'Terminated' | 'Quota Full' | 'Security Terminated';
    countryCode?: string;
    allowedCountries?: string[];
  }
) {
  const {
    survey,
    clientIp,
    cleanVendorId,
    cleanPanelistId = '',
    effectiveUid,
    rawPid,
    activityMessage,
    blockedReason,
    statusCode,
    statusText,
    countryCode,
    allowedCountries,
  } = opts;
  const sid = survey._id.toString();

  let vendor: any = null;
  if (cleanVendorId && mongoose.Types.ObjectId.isValid(cleanVendorId)) {
    vendor = await Vendor.findById(cleanVendorId).lean();
    if (!vendor) {
      const { default: VendorLite } = await import('./vendor-lite/vendorModel.js').catch(() => ({
        default: null,
      }));
      if (VendorLite) vendor = await VendorLite.findById(cleanVendorId).lean();
    }
  }

  const resolvedPid =
    rawPid && !isPlaceholderToken(rawPid) ? rawPid : extractPidFromSurveyDoc(survey, sid);

  let redirectUrl = '';
  if (vendor) {
    const rawVendorUrl =
      statusCode === 2
        ? vendor.terminate_url || vendor.redirectLinks?.terminate || ''
        : statusCode === 3
        ? vendor.quota_full_url ||
          vendor.redirectLinks?.quotaFull ||
          vendor.terminate_url ||
          vendor.redirectLinks?.terminate ||
          ''
        : vendor.security_terminated_url ||
          vendor.redirectLinks?.securityTerminated ||
          vendor.terminate_url ||
          vendor.redirectLinks?.terminate ||
          '';
    if (rawVendorUrl) {
      redirectUrl = buildVendorRedirectUrl(rawVendorUrl, effectiveUid, resolvedPid);
    }
  }

  SurveyRedirectLogs.create({
    pid: resolvedPid || sid,
    uid: effectiveUid || 'anonymous',
    status: statusCode,
    statusText,
    ipAddress: clientIp,
    userAgent: req.get('User-Agent') || 'Unknown',
    vendorId: vendor ? String(vendor._id || vendor.id || '') : cleanVendorId,
    panelistId: cleanPanelistId || '',
    surveyId: sid,
  }).catch((err) => console.error('Error creating blocked-entry redirect log:', err));

  ActivityLog.create({
    message: activityMessage,
    type: 'warning',
  }).catch((err) => console.error('Error logging blocked-entry activity:', err));

  res.json({
    allowed: false,
    terminated: statusCode === 2,
    quotaFull: statusCode === 3,
    securityTerminated: statusCode === 4,
    blockedReason,
    countryCode: countryCode || undefined,
    allowedCountries: allowedCountries?.length ? allowedCountries : undefined,
    ipAddress: clientIp,
    pid: resolvedPid,
    uid: effectiveUid,
    hasVendorRedirect: Boolean(redirectUrl),
    redirectUrl: redirectUrl || undefined,
  });
}

// Track & enforce country, quota, unique UID (Terminated), and unique IP (Security Terminated) per survey
app.post('/api/surveys/:id/entry-check', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }

    const survey: any = await Survey.findById(id).lean();
    if (!survey) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }

    const isManager = req.user?.role === 'admin' || req.user?.role === 'subadmin';
    if (survey.status !== 'active' && !isManager) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }

    const { vendorId, panelistId, uid, pid, entryToken } = (req.body || {}) as {
      vendorId?: string;
      panelistId?: string;
      uid?: string;
      pid?: string;
      entryToken?: string;
    };

    const sid = survey._id.toString();
    const clientIp = getClientIp(req);
    const countryCode = resolveCountryCode(req, clientIp);
    const cleanVendorId = String(vendorId || '').trim();
    let cleanPanelistId = String(panelistId || (req.user?.role === 'panelist' ? req.user._id.toString() : '') || '').trim();
    if (cleanPanelistId && !mongoose.isValidObjectId(cleanPanelistId)) {
      cleanPanelistId = '';
    }
    const cleanUid = String(uid || req.user?._id?.toString() || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim();
    const rawPid = String(pid || '').trim();

    // 1. Enforce allowed countries if configured (or derived when only country-specific links exist)
    const configuredAllowed = normalizeCountryCodes(survey.allowedCountries);
    const mappedCountries = normalizeCountryLinks(survey.countryLinks).map((c) => c.countryCode);
    const allowedCountries =
      configuredAllowed.length > 0
        ? configuredAllowed
        : !String(survey.link || '').trim() && mappedCountries.length > 0
        ? mappedCountries
        : [];
    if (allowedCountries.length > 0 && (!countryCode || !allowedCountries.includes(countryCode))) {
      await sendBlockedEntryResponse(req, res, {
        survey,
        clientIp,
        cleanVendorId,
        cleanPanelistId,
        effectiveUid: cleanUid,
        rawPid,
        blockedReason: 'country',
        statusCode: 4,
        statusText: 'Security Terminated',
        countryCode: countryCode || 'UNKNOWN',
        allowedCountries,
        activityMessage: `Geo-blocked (${countryCode || 'UNKNOWN'}) on "${survey.title}" from ${clientIp} (allowed: ${allowedCountries.join(', ')})`,
      });
      return;
    }

    const resolvedTargetLink = resolveTargetSurveyLink(survey, countryCode) || undefined;

    // 1b. Enforce survey quota if configured (> 0)
    const surveyQuota = Number(survey.quota || 0);
    if (surveyQuota > 0) {
      const completeCount = await getSurveyCompleteCount(survey);
      if (completeCount >= surveyQuota) {
        await sendBlockedEntryResponse(req, res, {
          survey,
          clientIp,
          cleanVendorId,
          cleanPanelistId,
          effectiveUid: cleanUid,
          rawPid,
          blockedReason: 'quota_full',
          statusCode: 3,
          statusText: 'Quota Full',
          countryCode: countryCode || undefined,
          activityMessage: `Quota full (${completeCount}/${surveyQuota}) reached on "${survey.title}"`,
        });
        return;
      }
    }

    const checkUid = survey.strictUidCheck !== false && Boolean(cleanUid);
    const checkIp = survey.strictIpCheck !== false;

    if (!checkUid && !checkIp) {
      res.json({
        allowed: true,
        entryToken: '',
        ipAddress: clientIp,
        countryCode: countryCode || undefined,
        resolvedLink: resolvedTargetLink,
        ipCheckDisabled: true,
      });
      return;
    }

    const [existingUid, existingIp] = await Promise.all([
      checkUid ? SurveyUidAttempt.findOne({ surveyId: sid, uid: cleanUid }) : Promise.resolve(null),
      checkIp ? SurveyIpAttempt.findOne({ surveyId: sid, ipAddress: clientIp }) : Promise.resolve(null),
    ]);

    // Same visit continuation (e.g. PreScreener -> InternalSurvey handoff)
    const tokenClean = String(entryToken || '').trim();
    if (
      tokenClean &&
      ((existingUid && existingUid.entryToken === tokenClean) ||
        (existingIp && existingIp.entryToken === tokenClean))
    ) {
      res.json({
        allowed: true,
        entryToken: tokenClean,
        ipAddress: clientIp,
        countryCode: countryCode || undefined,
        resolvedLink: resolvedTargetLink,
      });
      return;
    }

    // 2. Duplicate UID -> Terminate redirect (status 2)
    if (existingUid) {
      await sendBlockedEntryResponse(req, res, {
        survey,
        clientIp,
        cleanVendorId,
        cleanPanelistId,
        effectiveUid: cleanUid,
        rawPid,
        blockedReason: 'duplicate_uid',
        statusCode: 2,
        statusText: 'Terminated',
        countryCode: countryCode || undefined,
        activityMessage: `Duplicate UID (${cleanUid}) blocked (Terminated) on "${survey.title}" from ${clientIp}`,
      });
      return;
    }

    // 3. Duplicate IP (with different/no UID) -> Security Terminated (status 4)
    if (existingIp) {
      await sendBlockedEntryResponse(req, res, {
        survey,
        clientIp,
        cleanVendorId,
        cleanPanelistId,
        effectiveUid: cleanUid || existingIp.uid || '',
        rawPid,
        blockedReason: 'duplicate_ip',
        statusCode: 4,
        statusText: 'Security Terminated',
        countryCode: countryCode || undefined,
        activityMessage: `Duplicate IP blocked (Security Terminated) on "${survey.title}" from ${clientIp}`,
      });
      return;
    }

    // Record first-time entry for enabled UID and/or IP tracking
    const visitEntryToken = crypto.randomUUID();
    const source = cleanVendorId ? 'vendor' : 'panel';

    if (checkUid) {
      try {
        await SurveyUidAttempt.create({
          surveyId: sid,
          uid: cleanUid,
          source,
          vendorId: cleanVendorId,
          ipAddress: clientIp,
          entryToken: visitEntryToken,
        });
      } catch (err: any) {
        if (err?.code === 11000) {
          await sendBlockedEntryResponse(req, res, {
            survey,
            clientIp,
            cleanVendorId,
            cleanPanelistId,
            effectiveUid: cleanUid,
            rawPid,
            blockedReason: 'duplicate_uid',
            statusCode: 2,
            statusText: 'Terminated',
            countryCode: countryCode || undefined,
            activityMessage: `Duplicate UID (${cleanUid}) blocked (Terminated) on "${survey.title}" from ${clientIp}`,
          });
          return;
        }
        throw err;
      }
    }

    if (checkIp) {
      try {
        await SurveyIpAttempt.create({
          surveyId: sid,
          ipAddress: clientIp,
          source,
          vendorId: cleanVendorId,
          uid: cleanUid,
          entryToken: visitEntryToken,
        });
      } catch (err: any) {
        if (err?.code === 11000) {
          await sendBlockedEntryResponse(req, res, {
            survey,
            clientIp,
            cleanVendorId,
            cleanPanelistId,
            effectiveUid: cleanUid,
            rawPid,
            blockedReason: 'duplicate_ip',
            statusCode: 4,
            statusText: 'Security Terminated',
            countryCode: countryCode || undefined,
            activityMessage: `Duplicate IP blocked (Security Terminated) on "${survey.title}" from ${clientIp}`,
          });
          return;
        }
        throw err;
      }
    }

    res.json({
      allowed: true,
      entryToken: visitEntryToken,
      ipAddress: clientIp,
      countryCode: countryCode || undefined,
      resolvedLink: resolvedTargetLink,
    });
  } catch (e) {
    console.error('Survey entry-check failed:', e);
    res.status(500).json({ error: 'Failed to verify survey entry' });
  }
});

app.delete('/api/surveys/:id/ip-locks', requireAdminOrSubAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const [ipResult, uidResult] = await Promise.all([
      SurveyIpAttempt.deleteMany({ surveyId: id }),
      SurveyUidAttempt.deleteMany({ surveyId: id }),
    ]);
    const clearedIps = ipResult.deletedCount || 0;
    const clearedUids = uidResult.deletedCount || 0;
    res.json({
      ok: true,
      cleared: clearedIps + clearedUids,
      clearedIps,
      clearedUids,
    });
  } catch (e) {
    console.error('Failed to clear survey IP & UID locks:', e);
    res.status(500).json({ error: 'Failed to clear IP & UID locks' });
  }
});

// ---------- Vendors ----------
app.get('/api/vendors', async (req, res) => {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.createdBy) {
      filter.createdBy = String(req.query.createdBy);
    }
    const vendors = await Vendor.find(filter).sort({ createdAt: -1 });
    res.json({ vendors: vendors.map((v) => v.toJSON()) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load vendors' });
  }
});

app.post('/api/vendors', requireAdminOrSubAdmin, async (req: AuthedRequest, res) => {
  try {
    const { name, redirectLinks } = req.body as {
      name?: string;
      redirectLinks?: {
        complete: string;
        terminate: string;
        quotaFull: string;
        securityTerminated?: string;
      };
    };
    if (!name?.trim() || !redirectLinks?.complete || !redirectLinks?.terminate || !redirectLinks?.quotaFull) {
      res.status(400).json({ error: 'Invalid vendor payload' });
      return;
    }
    const creatorId = req.user?._id?.toString() || '';
    const creatorName = (req.user?.name || req.user?.email || '').trim();
    const v = await Vendor.create({
      name: name.trim(),
      redirectLinks: {
        complete: redirectLinks.complete.trim(),
        terminate: redirectLinks.terminate.trim(),
        quotaFull: redirectLinks.quotaFull.trim(),
        securityTerminated: (redirectLinks.securityTerminated || '').trim(),
      },
      createdBy: creatorId,
      createdByName: creatorName,
    });
    await ActivityLog.create({
      message: `Vendor added: ${v.name}${creatorName ? ` (by ${creatorName})` : ''}`,
      type: 'info',
    });
    res.status(201).json({ vendor: v.toJSON() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to create vendor' });
  }
});

app.post('/api/vendors/:id/assign-survey', requireAdminOrSubAdmin, async (req: AuthedRequest, res) => {
  try {
    const { id } = req.params;
    const { surveyId, pid } = req.body as { surveyId?: string; pid?: string };
    if (!mongoose.isValidObjectId(id) || !surveyId || !mongoose.isValidObjectId(surveyId)) {
      res.status(400).json({ error: 'Valid vendor and survey IDs are required' });
      return;
    }

    const vendor = await Vendor.findById(id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }

    const survey = await Survey.findById(surveyId);
    if (!survey) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }

    const sidStr = survey._id.toString();
    const filtered = (vendor.assignedSurveys || []).filter(
      (item: any) => String(item.surveyId) !== sidStr
    );
    filtered.push({
      surveyId: sidStr,
      pid: (pid || '').trim(),
      assignedAt: new Date(),
    });
    vendor.set('assignedSurveys', filtered);
    await vendor.save();

    await ActivityLog.create({
      message: `Survey "${survey.title}" assigned to vendor "${vendor.name}"`,
      type: 'info',
    });

    res.json({ vendor: vendor.toJSON() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to assign survey to vendor' });
  }
});

app.delete('/api/vendors/:id/assign-survey/:surveyId', requireAdminOrSubAdmin, async (req: AuthedRequest, res) => {
  try {
    const { id, surveyId } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const vendor = await Vendor.findById(id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found' });
      return;
    }
    const remaining = (vendor.assignedSurveys || []).filter(
      (item: any) => String(item.surveyId) !== String(surveyId)
    );
    vendor.set('assignedSurveys', remaining);
    await vendor.save();
    res.json({ vendor: vendor.toJSON() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to unassign survey' });
  }
});

app.delete('/api/vendors/:id', requireAdminOrSubAdmin, async (req: AuthedRequest, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const existing = await Vendor.findById(id);
    if (!existing) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    if (req.user?.role !== 'admin' && existing.createdBy !== req.user?._id.toString()) {
      res.status(403).json({ error: 'You can only delete your own vendors' });
      return;
    }
    await Vendor.findByIdAndDelete(id);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to delete vendor' });
  }
});

// ---------- Rewards ----------
app.get('/api/rewards', async (_req, res) => {
  try {
    const rewards = await Reward.find().sort({ pointsCost: 1 });
    res.json({ rewards: rewards.map((r) => r.toJSON()) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load rewards' });
  }
});

app.post('/api/rewards/redeem', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const { rewardId } = req.body as { rewardId?: string };
    if (!rewardId) {
      res.status(400).json({ error: 'Reward ID is required' });
      return;
    }

    const user = await User.findById(req.user!._id);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const reward = await Reward.findById(rewardId);
    if (!reward) {
      res.status(404).json({ error: 'Reward not found' });
      return;
    }

    if (!reward.inStock) {
      res.status(400).json({ error: 'This reward is currently out of stock' });
      return;
    }

    // Minimum 5,000 points threshold to redeem
    if (user.points < 5000) {
      res.status(400).json({
        error: `Minimum 5,000 points required to redeem rewards. You currently have ${user.points.toLocaleString()} points (${(5000 - user.points).toLocaleString()} more points needed).`,
      });
      return;
    }

    if (user.points < reward.pointsCost) {
      res.status(400).json({
        error: `Insufficient points for this reward. Cost is ${reward.pointsCost.toLocaleString()} points, but you have ${user.points.toLocaleString()} points.`,
      });
      return;
    }

    // Deduct points and track redemption
    user.points -= reward.pointsCost;
    user.rewardsRedeemed = (user.rewardsRedeemed || 0) + 1;
    user.lastRedemption = reward.name;
    await user.save();

    await ActivityLog.create({
      message: `${user.name} redeemed reward: ${reward.name} for ${reward.pointsCost} points`,
      type: 'info',
    });

    res.json({
      success: true,
      message: `🎉 Successfully redeemed ${reward.name}! Your reward voucher details have been dispatched.`,
      user: userJson(user),
      reward: reward.toJSON(),
    });
  } catch (e) {
    console.error('Error redeeming reward:', e);
    res.status(500).json({ error: 'Failed to redeem reward' });
  }
});

// ---------- Responses & completion ----------
app.get('/api/responses', requireAdmin, async (_req, res) => {
  try {
    const responses = await Response.find().sort({ createdAt: -1 });
    res.json({
      responses: responses.map((r) => {
        const j = r.toJSON() as Record<string, unknown>;
        return j;
      }),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load responses' });
  }
});

app.post('/api/responses', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const { surveyId, status, vendorId, panelistId, preScreenerAnswers, failureReason, userId: bodyUserId } = req.body as {
      surveyId?: string;
      status?: 'complete' | 'terminate' | 'quota_full';
      vendorId?: string;
      panelistId?: string;
      preScreenerAnswers?: { questionId: string; value: string | number | boolean }[];
      failureReason?: string;
      userId?: string;
    };
    const userId = req.user?._id?.toString() || req.user?.id || (bodyUserId && bodyUserId !== 'undefined' ? bodyUserId : undefined);
    const resolvedPanelistId = String(
      panelistId || (req.user?.role === 'panelist' ? req.user._id.toString() : '') || ''
    ).trim();

    if (!surveyId || !status) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const survey = await Survey.findById(surveyId);
    if (!survey) {
      return res.status(404).json({ message: 'Survey not found' });
    }
    const sid = survey._id.toString();

    // Only check for duplicates if user is logged in
    if (userId && status === 'complete') {
      console.log('=== DUPLICATE CHECK DEBUG ===');
      console.log('User ID:', userId);
      console.log('Survey ID:', sid);
      console.log('Vendor ID:', vendorId);
      console.log('Vendor ID type:', typeof vendorId);

      // First, let's see all existing responses for this user+survey
      const allExisting = await Response.find({
        surveyId: sid,
        userId: userId,
        status: 'complete'
      });
      console.log('All existing completions for this user+survey:', allExisting.length);
      allExisting.forEach(r => {
        console.log('- Response vendorId:', r.vendorId, 'type:', typeof r.vendorId);
      });

      const existing = await Response.findOne({
        surveyId: sid,
        userId: userId,
        status: 'complete',
        vendorId: vendorId || null // Match vendorId exactly (null for non-vendor)
      });
      console.log('Matching completion found:', existing ? 'YES' : 'NO');
      console.log('==========================');

      if (existing) {
        res.status(400).json({ error: 'Survey already completed' });
        return;
      }
    }

    // Extract user information from pre-screener answers
    const extractUserInfo = (answers: { questionId: string; value: string | number | boolean }[]) => {
      const userInfo: any = {};

      answers.forEach(answer => {
        const questionId = answer.questionId.toLowerCase();
        const value = answer.value;

        if (questionId.includes('age') && typeof value === 'number') {
          userInfo.age = value;
        } else if (questionId.includes('name') && typeof value === 'string') {
          userInfo.name = value;
        } else if (questionId.includes('email') && typeof value === 'string') {
          userInfo.email = value;
        } else if (questionId.includes('gender') && typeof value === 'string') {
          userInfo.gender = value;
        } else if ((questionId.includes('location') || questionId.includes('city') || questionId.includes('country')) && typeof value === 'string') {
          userInfo.location = value;
        }
      });

      return userInfo;
    };

    const r = await Response.create({
      surveyId: survey._id.toString(),
      vendorId: vendorId || undefined,
      panelistId: resolvedPanelistId || undefined,
      userId: userId,
      status,
      preScreenerAnswers: preScreenerAnswers || [],
      failureReason: failureReason || undefined,
      userInfo: preScreenerAnswers ? extractUserInfo(preScreenerAnswers) : undefined,
    });

    console.log('Response created with vendorId:', vendorId, 'panelistId:', resolvedPanelistId || 'none', 'for survey:', survey._id.toString());

    // Update vendor completion tracking if this is a vendor completion
    if (status === 'complete' && vendorId) {
      try {
        await Vendor.findByIdAndUpdate(vendorId, {
          $addToSet: { completedSurveys: survey._id },
          $inc: { totalCompletions: 1 }
        });
        console.log(`Vendor completion tracked: ${vendorId} for survey ${survey._id}`);
      } catch (vendorError) {
        console.error('Failed to update vendor completion tracking:', vendorError);
      }
    }

    // Award points to the panelist / user upon survey completion
    let updatedUserJson: Record<string, unknown> | undefined = undefined;
    if (status === 'complete' && userId && mongoose.isValidObjectId(userId)) {
      try {
        const userToAward = await User.findById(userId);
        if (userToAward) {
          const rewardPts =
            userToAward.role === 'panelist' || Boolean(resolvedPanelistId)
              ? 0
              : typeof survey.pointsReward === 'number'
                ? survey.pointsReward
                : 500;
          userToAward.points = (userToAward.points || 0) + rewardPts;
          userToAward.surveysCompleted = (userToAward.surveysCompleted || 0) + 1;
          await userToAward.save();
          console.log(`✅ Awarded ${rewardPts} points to user ${userToAward.name} (${userId}). Total balance: ${userToAward.points}`);
          updatedUserJson = userJson(userToAward);
        }
      } catch (awardErr) {
        console.error('Failed to award points to user on response completion:', awardErr);
      }
    }

    const uname =
      req.user && 'name' in req.user ? (req.user as { name?: string }).name : 'A respondent';
    if (status === 'complete') {
      await ActivityLog.create({
        message: `${uname} recorded response (complete) for: ${survey.title}`,
        type: 'success',
      });
    } else if (status === 'terminate') {
      const userInfo = preScreenerAnswers ? extractUserInfo(preScreenerAnswers) : {};
      const ageInfo = userInfo.age ? ` (age: ${userInfo.age})` : '';
      const failureInfo = failureReason ? ` - Reason: ${failureReason}` : '';
      await ActivityLog.create({
        message: `${uname} did not qualify for: ${survey.title}${ageInfo}${failureInfo}${vendorId ? ' (vendor flow)' : ''}`,
        type: 'warning',
      });
    } else if (status === 'quota_full') {
      await ActivityLog.create({
        message: `Quota full for: ${survey.title}`,
        type: 'warning',
      });
    }

    res.status(201).json({ response: r.toJSON(), user: updatedUserJson });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to record response' });
  }
});

app.post('/api/internal-complete', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = await User.findById(req.user!._id);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const { surveyId, vendorId, panelistId } = req.body as {
      surveyId?: string;
      vendorId?: string;
      panelistId?: string;
    };
    const resolvedPanelistId = String(
      panelistId || (user.role === 'panelist' ? user._id.toString() : '') || ''
    ).trim();
    if (!surveyId || !mongoose.isValidObjectId(surveyId)) {
      res.status(400).json({ error: 'Invalid survey' });
      return;
    }
    const survey = await Survey.findById(surveyId);
    if (!survey) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    const isAdmin = req.user?.role === 'admin';
    if (survey.status !== 'active' && !isAdmin) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    if (survey.isExternal) {
      res.status(400).json({ error: 'Not an internal survey' });
      return;
    }

    const sid = survey._id.toString();
    const uid = user._id.toString();
    console.log('=== INTERNAL COMPLETION DEBUG ===');
    console.log('User ID:', uid);
    console.log('Survey ID:', sid);
    console.log('Vendor ID:', vendorId);
    console.log('Vendor ID type:', typeof vendorId);

    // First, let's see all existing responses for this user+survey
    const allExisting = await Response.find({
      surveyId: sid,
      userId: uid,
      status: 'complete'
    });
    console.log('All existing completions for this user+survey:', allExisting.length);
    allExisting.forEach(r => {
      console.log('- Response vendorId:', r.vendorId, 'type:', typeof r.vendorId);
    });

    const existing = await Response.findOne({
      surveyId: sid,
      userId: uid,
      status: 'complete',
      vendorId: vendorId || null // Match vendorId exactly (null for non-vendor)
    });
    console.log('Matching completion found:', existing ? 'YES' : 'NO');
    console.log('==============================');

    if (existing) {
      res.status(400).json({ error: 'Survey already completed' });
      return;
    }

    await Response.create({
      surveyId: survey._id.toString(),
      userId: user._id.toString(),
      vendorId: vendorId || undefined,
      panelistId: resolvedPanelistId || undefined,
      status: 'complete',
    });

    console.log('Internal completion response created with vendorId:', vendorId, 'panelistId:', resolvedPanelistId || 'none', 'for survey:', survey._id.toString());

    // Update vendor completion tracking if this is a vendor completion
    if (vendorId) {
      try {
        await Vendor.findByIdAndUpdate(vendorId, {
          $addToSet: { completedSurveys: survey._id },
          $inc: { totalCompletions: 1 }
        });
        console.log(`Vendor completion tracked: ${vendorId} for survey ${survey._id}`);
      } catch (vendorError) {
        console.error('Failed to update vendor completion tracking:', vendorError);
      }
    }
    if (user.role !== 'panelist' && !resolvedPanelistId) {
      user.points += survey.pointsReward;
    }
    user.surveysCompleted += 1;
    await user.save();

    await ActivityLog.create({
      message: `${user.name} completed internal survey: ${survey.title}`,
      type: 'success',
    });

    const fresh = await User.findById(user._id);
    res.json({ user: fresh ? userJson(fresh) : userJson(user) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to complete survey' });
  }
});

app.get('/api/my-responses', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const list = await Response.find({ userId: req.user!._id }).sort({ createdAt: -1 });
    res.json({ responses: list.map((r) => r.toJSON()) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load responses' });
  }
});

// ---------- Survey Tracking ----------
app.post('/api/survey-tracking/start', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const { surveyId } = req.body;
    if (!surveyId) {
      res.status(400).json({ error: 'Survey ID is required' });
      return;
    }

    // Generate unique click ID (PID)
    const clickId = `PID_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // Get user ID (authenticated or anonymous)
    const userId = req.user?._id?.toString() || `anonymous_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // Get real IP address
    const ipAddress = getClientIp(req);

    res.json({
      clickId,
      userId,
      ipAddress,
      message: 'Survey tracking initialized'
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to initialize survey tracking' });
  }
});

app.post('/api/survey-tracking/complete', optionalAuth, async (req: AuthedRequest, res: any) => {
  try {
    const { surveyId, userId, clickId, status } = (req as any).body;

    if (!surveyId || !userId || !clickId || !status) {
      res.status(400).json({ error: 'All fields are required: surveyId, userId, clickId, status' });
      return;
    }

    if (!['completed', 'terminated', 'quota_full'].includes(status)) {
      res.status(400).json({ error: 'Invalid status. Must be: completed, terminated, or quota_full' });
      return;
    }

    // Get real IP address
    const ipAddress = getClientIp(req);

    // Create tracking record
    const tracking = await SurveyTracking.create({
      surveyId,
      userId,
      clickId,
      ipAddress,
      status,
      timestamp: new Date(),
    });

    // Determine redirect URL based on status
    let redirectUrl = `/survey-result/${clickId}`;

    res.json({
      tracking: tracking.toJSON(),
      redirectUrl,
      message: 'Survey tracking completed successfully'
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to complete survey tracking' });
  }
});

app.get('/api/survey-tracking/:clickId', async (req, res) => {
  try {
    const { clickId } = req.params;

    const tracking = await SurveyTracking.findOne({ clickId });
    if (!tracking) {
      res.status(404).json({ error: 'Tracking record not found' });
      return;
    }

    res.json({ tracking: tracking.toJSON() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load tracking record' });
  }
});

app.get('/api/survey-tracking', requireAdmin, async (_req: any, res) => {
  try {
    const logs = await SurveyTracking.find().sort({ timestamp: -1 });
    res.json({
      logs: logs.map(log => log.toJSON())
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load survey tracking logs' });
  }
});

// ---------- Survey Session Register (Vendor / Panelist Flow) ----------
app.post('/api/survey-session/register', async (req, res) => {
  try {
    const { surveyId, vendorId, panelistId, uid, pid } = req.body;
    const cleanUid = String(uid || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const cleanVendorId = String(vendorId || '').trim();
    const cleanPanelistId = String(panelistId || '').trim();
    const cleanPid = pid ? String(pid).replace(/[\u200B-\u200D\uFEFF]/g, '').trim() : '';

    if (!cleanUid || (!cleanVendorId && !cleanPanelistId)) {
      return res.status(400).json({ error: 'uid and vendorId (or panelistId) are required' });
    }

    if (!cleanVendorId && cleanPanelistId) {
      if (!mongoose.Types.ObjectId.isValid(cleanPanelistId)) {
        return res.status(404).json({ error: 'Panelist not found' });
      }
      const panelistUser = await User.findOne({
        _id: cleanPanelistId,
        role: 'panelist',
        isActive: { $ne: false },
      }).select('_id name');
      if (!panelistUser) {
        return res.status(404).json({ error: 'Panelist not found' });
      }

      const updatePayload: Record<string, unknown> = {
        identifier: cleanUid,
        vendor_id: null,
        panelist_id: panelistUser._id.toString(),
        actual_user_id: cleanUid,
        survey_id: surveyId ? String(surveyId).trim() : null,
        base_url: 'panelist_flow',
        identifier_param_name: 'uid',
        created_at: new Date(),
      };
      if (cleanPid && !isPlaceholderToken(cleanPid)) {
        updatePayload.vendor_pid = cleanPid;
      }

      const session = await SurveySession.findOneAndUpdate(
        { identifier: cleanUid },
        updatePayload,
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      console.log(`✅ Registered panelist survey session: UID=${cleanUid}, Panelist=${panelistUser.name || cleanPanelistId}, PID=${updatePayload.vendor_pid || 'auto'}`);
      return res.json({ success: true, session });
    }

    // Verify vendor
    let vendor: any = null;
    if (mongoose.Types.ObjectId.isValid(cleanVendorId)) {
      vendor = await Vendor.findById(cleanVendorId);
    }
    if (!vendor) {
      try {
        const { default: VendorLite } = await import('./vendor-lite/vendorModel.js');
        if (VendorLite && mongoose.Types.ObjectId.isValid(cleanVendorId)) {
          vendor = await VendorLite.findById(cleanVendorId);
        }
      } catch (err) {
        console.warn('VendorLite import/lookup error:', err);
      }
    }

    if (!vendor) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    // Upsert session in SurveySession collection
    const updatePayload: Record<string, unknown> = {
      identifier: cleanUid,
      vendor_id: vendor._id,
      actual_user_id: cleanUid,
      survey_id: surveyId ? String(surveyId).trim() : null,
      base_url: 'vendor_flow',
      identifier_param_name: 'uid',
      created_at: new Date(),
    };
    if (cleanPid && !isPlaceholderToken(cleanPid)) {
      updatePayload.vendor_pid = cleanPid;
    }

    const session = await SurveySession.findOneAndUpdate(
      { identifier: cleanUid },
      updatePayload,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    console.log(`✅ Registered vendor survey session: UID=${cleanUid}, Vendor=${vendor.name || vendor.vendor_name || vendor._id}, PID=${updatePayload.vendor_pid || 'auto'}`);
    res.json({ success: true, session });
  } catch (e) {
    console.error('Failed to register survey session:', e);
    res.status(500).json({ error: 'Failed to register survey session' });
  }
});

// ---------- Survey Redirect Tracking ----------
function getQueryParamInsensitive(query: Record<string, unknown>, keys: string[]): string {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(query)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of keys) {
    const val = lowerMap.get(key.toLowerCase());
    if (val !== undefined && val !== null) {
      const cleaned = String(val).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
      if (cleaned !== '') return cleaned;
    }
  }
  return '';
}

async function findSurveySessionByUid(effectiveUid: string): Promise<any | null> {
  const escapedUid = effectiveUid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let session = await SurveySession.findOne({ identifier: effectiveUid })
    .populate('vendor_id')
    .exec();
  if (session) return session;

  session = await SurveySession.findOne({ identifier: new RegExp(`^${escapedUid}$`, 'i') })
    .populate('vendor_id')
    .exec();
  if (session) return session;

  // Handle provider callbacks that accidentally append a fixed suffix like "21" (e.g. uid=[identifier]21)
  if (effectiveUid.endsWith('21') && effectiveUid.length > 4) {
    const stripped = effectiveUid.slice(0, -2);
    const escapedStripped = stripped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    session = await SurveySession.findOne({ identifier: new RegExp(`^${escapedStripped}$`, 'i') })
      .sort({ created_at: -1 })
      .populate('vendor_id')
      .exec();
    if (session) {
      console.log(`✅ Matched survey session after stripping trailing "21": ${effectiveUid} -> ${session.identifier}`);
      return session;
    }
  }

  // Fallback: match a recent session whose identifier is a strict prefix with a short provider suffix (<= 6 chars)
  if (effectiveUid.length >= 5) {
    const lowerUid = effectiveUid.toLowerCase();
    const recentSessions = await SurveySession.find()
      .sort({ created_at: -1 })
      .limit(50)
      .populate('vendor_id')
      .exec();

    const candidates = recentSessions.filter((s: any) => {
      const id = String(s.identifier || '').trim().toLowerCase();
      return id.length >= 3 && lowerUid.startsWith(id) && lowerUid.length - id.length <= 6;
    });
    if (candidates.length > 0) {
      candidates.sort((a: any, b: any) => String(b.identifier).length - String(a.identifier).length);
      console.log(`✅ Matched survey session via prefix fallback: ${effectiveUid} -> ${candidates[0].identifier}`);
      return candidates[0];
    }
  }

  return null;
}

function normalizeStatusCode(rawStatus: string): number {
  if (!rawStatus) return 1;
  const n = Number(rawStatus);
  if (!Number.isNaN(n) && [1, 2, 3, 4].includes(n)) return n;
  const s = rawStatus.toLowerCase().trim();
  if (['complete', 'completed', 'success', '1'].includes(s)) return 1;
  if (['terminate', 'terminated', 'screenout', 'fail', '2'].includes(s)) return 2;
  if (['quota', 'quotafull', 'quota_full', 'quota-full', 'overquota', '3'].includes(s)) return 3;
  if (['security', 'security_terminated', 'security-block', 'fraud', '4'].includes(s)) return 4;
  return 1;
}

async function resolveRedirectPid(surveySession: any, incomingPid: string): Promise<string> {
  if (surveySession?.vendor_pid && !isPlaceholderToken(String(surveySession.vendor_pid))) {
    return String(surveySession.vendor_pid).trim();
  }
  if (incomingPid && !isPlaceholderToken(String(incomingPid))) {
    return String(incomingPid).trim();
  }
  if (surveySession?.survey_id) {
    const sidStr = String(surveySession.survey_id).trim();
    if (mongoose.Types.ObjectId.isValid(sidStr)) {
      try {
        const linkedSurvey: any = await Survey.findById(sidStr).lean();
        return extractPidFromSurveyDoc(linkedSurvey, sidStr);
      } catch {
        return sidStr;
      }
    } else if (!isPlaceholderToken(sidStr)) {
      return sidStr;
    }
  }
  return '';
}

app.get('/api/redirect', async (req, res) => {
  try {
    // 🔥 STEP 1: IDENTIFY PARAMS - Handle pid, uid, user_id, rid, status, vendorId (case-insensitive)
    const q = req.query as Record<string, unknown>;
    const pid = getQueryParamInsensitive(q, ['pid', 'projectid', 'project_id', 'surveyid', 'survey_id']);
    const effectiveUid = getQueryParamInsensitive(q, [
      'uid', 'user_id', 'userid', 'rid', 'respid', 'user',
      'participant_id', 'respondent_id', 'click_id', 'clickid', 'subid'
    ]);
    const rawStatus = getQueryParamInsensitive(q, ['status', 's', 'result']);
    const explicitVendorId = getQueryParamInsensitive(q, ['vendorId', 'vendor_id', 'vendor']);
    const status = rawStatus;

    console.log("🔥 /api/redirect HIT ==========================================");
    console.log("   PID:", pid);
    console.log("   UID:", effectiveUid);
    console.log("   Status:", status);
    console.log("   VendorID:", explicitVendorId || 'none');
    console.log("   Request URL:", req.url);
    console.log("================================================================");

    // 🔥 VALIDATION: Reject if uid looks like an IP address
    const isIpAddress = (str: string) => {
      const ipPattern = /^(\d{1,3}\.){3}\d{1,3}$/;
      return ipPattern.test(str);
    };

    if (effectiveUid && isIpAddress(effectiveUid)) {
      console.error("❌ INVALID UID: IP address detected instead of user ID:", effectiveUid);
      return res.status(400).json({
        success: false,
        error: 'Invalid uid parameter: IP address detected. Please provide a valid user ID.'
      });
    }

    // 🔥 STEP 2: LOOKUP SESSION - Find session by uid (with fallback to Response and explicit vendorId)
    let surveySession: any = null;
    let vendor: any = null;

    if (effectiveUid) {
      try {
        console.log("🔍 STEP 2: Looking up survey session for uid:", effectiveUid);
        surveySession = await findSurveySessionByUid(effectiveUid);

        if (surveySession) {
          console.log("✅ STEP 2: Survey session FOUND");
          console.log("   - Session ID:", surveySession._id);
          console.log("   - Identifier:", surveySession.identifier);
          console.log("   - Vendor ID (from session):", surveySession.vendor_id?._id || surveySession.vendor_id);
          console.log("   - Actual User ID:", surveySession.actual_user_id);
          console.log("   - Survey ID (PID):", surveySession.survey_id);

          vendor = surveySession.vendor_id;

          if (!vendor || (!vendor.complete_url && !vendor.redirectLinks?.complete)) {
            console.log("⚠️ Vendor not populated or missing URLs, trying Vendor / VendorLite lookup...");
            const vid = vendor?._id || surveySession.vendor_id;
            if (vid && mongoose.Types.ObjectId.isValid(String(vid))) {
              vendor = await Vendor.findById(vid);
            }
            if (!vendor || (!vendor.complete_url && !vendor.redirectLinks?.complete)) {
              try {
                const { default: VendorLite } = await import('./vendor-lite/vendorModel.js');
                const vendorLite = await VendorLite.findById(vid);
                if (vendorLite) {
                  console.log("✅ Found vendor in VendorLite collection");
                  vendor = vendorLite;
                }
              } catch (vendorLookupError) {
                const error = vendorLookupError as Error;
                console.error("❌ Error looking up VendorLite:", error.message);
              }
            }
          }
        } else {
          // Fallback: Check Response collection for previous vendor submission
          const candidateUids = [effectiveUid];
          if (effectiveUid.endsWith('21') && effectiveUid.length > 4) {
            candidateUids.push(effectiveUid.slice(0, -2));
          }
          const lastResponse: any = await Response.findOne({
            userId: { $in: candidateUids },
            vendorId: { $exists: true, $ne: null }
          }).sort({ createdAt: -1 });

          if (lastResponse && lastResponse.vendorId) {
            console.log("✅ Found vendor via recent Response record:", lastResponse.vendorId);
            if (mongoose.Types.ObjectId.isValid(lastResponse.vendorId)) {
              vendor = await Vendor.findById(lastResponse.vendorId);
              if (!vendor) {
                const { default: VendorLite } = await import('./vendor-lite/vendorModel.js').catch(() => ({ default: null }));
                if (VendorLite) vendor = await VendorLite.findById(lastResponse.vendorId);
              }
            }
            if (vendor) {
              const resolvedUid = lastResponse.userId || effectiveUid;
              surveySession = {
                actual_user_id: resolvedUid,
                vendor_id: vendor._id,
                identifier: resolvedUid
              };
            }
          }
        }
      } catch (sessionError) {
        console.error("❌ Error looking up survey session:", sessionError);
      }
    } else {
      console.log("⚠️ STEP 2: No uid provided");
    }

    // Fallback: explicit vendorId query parameter if provided (e.g., from internal vendor survey flow)
    if (!vendor && explicitVendorId && mongoose.Types.ObjectId.isValid(explicitVendorId)) {
      try {
        vendor = await Vendor.findById(explicitVendorId);
        if (!vendor) {
          const { default: VendorLite } = await import('./vendor-lite/vendorModel.js').catch(() => ({ default: null }));
          if (VendorLite) vendor = await VendorLite.findById(explicitVendorId);
        }
        if (vendor) {
          surveySession = {
            actual_user_id: effectiveUid || '',
            vendor_id: vendor._id,
            identifier: effectiveUid || ''
          };
        }
      } catch (err) {
        console.error("❌ Error looking up explicit vendorId:", err);
      }
    }

    // If survey session / vendor found, handle vendor redirect
    if (surveySession && vendor) {
      const statusCode = normalizeStatusCode(status);

      console.log("📋 STEP 3: Vendor data loaded");
      console.log("   - Vendor ID:", vendor?._id || vendor?.id);
      console.log("   - Has Complete URL:", !!(vendor?.complete_url || vendor?.redirectLinks?.complete));
      console.log("   - Has Terminate URL:", !!(vendor?.terminate_url || vendor?.redirectLinks?.terminate));
      console.log("   - Has Quota URL:", !!(vendor?.quota_full_url || vendor?.redirectLinks?.quotaFull));
      console.log("   - Has Security Terminated URL:", !!(vendor?.security_terminated_url || vendor?.redirectLinks?.securityTerminated));

      let vendorUrl = "";
      if (statusCode === 1) {
        vendorUrl = vendor.complete_url || vendor.redirectLinks?.complete || "";
        console.log(`🎯 Status 1 (Complete): URL = ${vendorUrl || "NOT FOUND"}`);
      } else if (statusCode === 2) {
        vendorUrl = vendor.terminate_url || vendor.redirectLinks?.terminate || "";
        console.log(`🎯 Status 2 (Terminate): URL = ${vendorUrl || "NOT FOUND"}`);
      } else if (statusCode === 3) {
        vendorUrl = vendor.quota_full_url || vendor.redirectLinks?.quotaFull || "";
        console.log(`🎯 Status 3 (Quota Full): URL = ${vendorUrl || "NOT FOUND"}`);
      } else if (statusCode === 4) {
        vendorUrl =
          vendor.security_terminated_url ||
          vendor.redirectLinks?.securityTerminated ||
          vendor.terminate_url ||
          vendor.redirectLinks?.terminate ||
          "";
        console.log(`🎯 Status 4 (Security Terminated): URL = ${vendorUrl || "NOT FOUND"}`);
      }

      if (vendorUrl) {
        const resolvedPid = await resolveRedirectPid(surveySession, pid);

        const uidVal = String(surveySession.actual_user_id || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
        const finalVendorUrl = buildVendorRedirectUrl(vendorUrl, uidVal, resolvedPid);

        console.log("🚀 Vendor redirect from session:", {
          statusCode,
          vendorId: vendor?._id || vendor?.id,
          actualUserId: uidVal,
          resolvedPid: resolvedPid || 'none',
          finalRedirectUrl: finalVendorUrl,
          source: 'survey_session'
        });

        // Non-blocking log creation
        const finalPid = resolvedPid || (pid ? String(pid) : "AUTO_" + Date.now());
        const statusMap: Record<string, string> = {
          "1": "Completed",
          "2": "Terminated",
          "3": "Quota Full",
          "4": "Security Terminated"
        };
        SurveyRedirectLogs.create({
          pid: finalPid,
          uid: uidVal || 'anonymous',
          status: statusCode,
          statusText: statusMap[String(statusCode)] || "Unknown",
          ipAddress: getClientIp(req),
          userAgent: req.get('User-Agent') || "Unknown",
          vendorId: String(vendor._id || vendor.id || ''),
          surveyId: surveySession.survey_id ? String(surveySession.survey_id) : '',
        }).catch(err => console.error("Error creating redirect log:", err));

        // For AJAX requests, return JSON
        if (req.get('Accept')?.includes('application/json')) {
          return res.json({
            success: true,
            redirectUrl: finalVendorUrl,
            hasVendorRedirect: true,
            source: 'survey_session'
          });
        }

        // For regular browser requests, redirect directly to vendor
        return res.redirect(finalVendorUrl);
      }
    }

    // 🔥 STEP 6: FALLBACK - If no vendor session found, return hasVendorRedirect: false for AJAX
    console.log("⚠️ No survey session found for vendor redirect");

    if (req.get('Accept')?.includes('application/json')) {
      return res.json({
        success: true,
        hasVendorRedirect: false,
        message: 'No vendor redirect configured for this user'
      });
    }

    const BASE_URL = process.env.FRONTEND_URL || "https://surveypanelgo.com";

    if (!effectiveUid || !status) {
      return res.redirect(`${BASE_URL}/error`);
    }

    const resolvedSessionPid = await resolveRedirectPid(surveySession, pid);
    const finalPid = resolvedSessionPid || (pid ? String(pid) : "AUTO_" + Date.now());
    const statusCode = normalizeStatusCode(status);
    const statusMap: Record<string, string> = {
      "1": "Completed",
      "2": "Terminated",
      "3": "Quota Full",
      "4": "Security Terminated"
    };

    const statusText = statusMap[String(statusCode)] || "Unknown";
    const ip = getClientIp(req);
    const timestamp = new Date().toISOString();

    SurveyRedirectLogs.create({
      pid: finalPid,
      uid: effectiveUid,
      status: statusCode,
      statusText: statusText,
      ipAddress: ip,
      userAgent: req.get('User-Agent') || "Unknown",
      panelistId: surveySession?.panelist_id ? String(surveySession.panelist_id) : '',
      surveyId: surveySession?.survey_id ? String(surveySession.survey_id) : '',
    }).catch(err => console.error("Error creating redirect log:", err));

    // Check for external survey mapping to enable auto-forwarding to vendors
    let vendorRedirectUrl = "";
    try {
      const { findTokenByUid, loadSurveys } = await import('./externalCreate.js');
      const token = await findTokenByUid(effectiveUid);
      const fallbackToken = await (async () => {
        if (!token) {
          const { findTokenByRid } = await import('./externalCreate.js');
          return findTokenByRid(effectiveUid);
        }
        return token;
      })();

      const finalToken = token || fallbackToken;

      if (finalToken) {
        const surveys = loadSurveys();
        const survey = surveys[finalToken];
        if (survey && survey.vendor) {
          let vendorUrl = "";
          if (statusCode === 1) vendorUrl = survey.vendor.complete_url;
          else if (statusCode === 2) vendorUrl = survey.vendor.terminate_url;
          else if (statusCode === 3) vendorUrl = survey.vendor.quota_full_url;
          else if (statusCode === 4) vendorUrl = survey.vendor.terminate_url;

          if (vendorUrl) {
            vendorRedirectUrl = vendorUrl.trim();
            const placeholderRegex = /\[(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|pid|respondent_id|value)\]|\{(identifier|uid|user_id|userid|id|rid|respid|click_id|clickid|pid|respondent_id|value)\}|###(UID|USER_ID|IDENTIFIER|RID)###|%%(UID|USER_ID|IDENTIFIER|RID)%%/gi;
            if (placeholderRegex.test(vendorRedirectUrl)) {
              vendorRedirectUrl = vendorRedirectUrl.replace(placeholderRegex, encodeURIComponent(effectiveUid));
            } else {
              const sep = vendorRedirectUrl.includes("?") ? "&" : "?";
              vendorRedirectUrl = `${vendorRedirectUrl}${sep}uid=${encodeURIComponent(effectiveUid)}`;
            }
            console.log(`🔥 Found vendor redirect for UID ${effectiveUid}: ${vendorRedirectUrl}`);
          }
        }
      }
    } catch (e: any) {
      console.warn("⚠️ Intercept lookup skipped or failed:", e.message);
    }

    // For AJAX requests, return JSON with vendor redirect URL
    if (req.get('Accept')?.includes('application/json')) {
      return res.json({
        success: true,
        redirectUrl: vendorRedirectUrl || undefined,
        hasVendorRedirect: !!vendorRedirectUrl
      });
    }

    // For regular browser requests
    if (vendorRedirectUrl) {
      return res.redirect(vendorRedirectUrl);
    }

    const redirectPages: Record<number, string> = {
      1: `/survey-result/success?pid=${finalPid}&uid=${encodeURIComponent(effectiveUid)}&status=1&ip=${encodeURIComponent(ip)}&time=${encodeURIComponent(timestamp)}`,
      2: `/survey-result/terminated?pid=${finalPid}&uid=${encodeURIComponent(effectiveUid)}&status=2&ip=${encodeURIComponent(ip)}&time=${encodeURIComponent(timestamp)}`,
      3: `/survey-result/quota-full?pid=${finalPid}&uid=${encodeURIComponent(effectiveUid)}&status=3&ip=${encodeURIComponent(ip)}&time=${encodeURIComponent(timestamp)}`,
      4: `/survey-result/security?pid=${finalPid}&uid=${encodeURIComponent(effectiveUid)}&status=4&ip=${encodeURIComponent(ip)}&time=${encodeURIComponent(timestamp)}`
    };

    const finalPath = redirectPages[statusCode] || redirectPages[2];
    const finalUrl = `${BASE_URL}${finalPath}`;

    console.log("🚀 Redirecting to frontend result:", finalUrl);
    return res.redirect(finalUrl);

  } catch (error) {
    console.error("❌ REDIRECT CRASH:", error);
    console.error("   Error message:", error.message);
    console.error("   Stack trace:", error.stack);
    console.error("   Request URL:", req.url);
    console.error("   Query params:", req.query);
    
    const fallback = process.env.FRONTEND_URL || "https://surveypanelgo.com";
    // For AJAX requests, return JSON error
    if (req.get('Accept')?.includes('application/json')) {
      return res.status(500).json({ 
        error: "Internal server error",
        details: error.message,
        stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
      });
    }
    return res.redirect(`${fallback}/error`);
  }
});

// ---------- Intercept External Flow Default Redirects ----------
// When an external provider ignores our custom callback URL and 
// hits these default routes instead, we intercept and reroute.
app.get("/survey/redirect/:type", async (req, res) => {
  const { type } = req.params;
  const { uid } = req.query as { uid: string };

  console.log("� INTERCEPTED:", type, uid);
  console.log("RID MAP CURRENT STATE:", ridToTokenMap);

  const { findTokenByRid, loadSurveys } = await import('./externalCreate.js');
  const token = findTokenByRid(uid);

  if (token) {
    const surveys = loadSurveys();
    const survey = surveys[token];

    if (!survey) {
      return res.send("Survey not found");
    }

    let redirectUrl = "";

    if (type === "complete") {
      redirectUrl = survey.vendor.complete_url;
    }

    if (type === "terminate") {
      redirectUrl = survey.vendor.terminate_url;
    }

    if (type === "quotafull" || type === "quota") {
      redirectUrl = survey.vendor.quota_full_url;
    }

    if (!redirectUrl) {
      return res.send("Vendor URL configuration missing");
    }

    const sep = redirectUrl.includes("?") ? "&" : "?";
    redirectUrl += `${sep}rid=${uid}`;

    return res.redirect(redirectUrl);
  }

  // fallback (internal flow)
  res.send("Internal redirect fallback");
});

// ---------- Redirect Analytics ----------
app.get('/api/redirect-logs', requireAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 50, pid, status, search, startDate, endDate } = req.query;
    const pageNum = Math.max(1, parseInt(page as string) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit as string) || 50));
    const skip = (pageNum - 1) * limitNum;

    const filter: any = {};
    if (pid) filter.pid = String(pid).trim();
    if (status && !isNaN(parseInt(status as string))) {
      filter.status = parseInt(status as string);
    }

    // Add general search functionality
    if (search) {
      const searchTerm = String(search).trim();
      if (searchTerm) {
        filter.$or = [
          { pid: { $regex: searchTerm, $options: 'i' } },
          { uid: { $regex: searchTerm, $options: 'i' } },
          { statusText: { $regex: searchTerm, $options: 'i' } },
          { ipAddress: { $regex: searchTerm, $options: 'i' } }
        ];
      }
    }

    // Add date range filtering
    if (startDate || endDate) {
      const dateFilter: any = {};
      if (startDate) {
        const start = new Date(startDate as string);
        if (!isNaN(start.getTime())) {
          dateFilter.$gte = start;
        }
      }
      if (endDate) {
        const end = new Date(endDate as string);
        if (!isNaN(end.getTime())) {
          end.setHours(23, 59, 59, 999);
          dateFilter.$lte = end;
        }
      }
      if (Object.keys(dateFilter).length > 0) {
        filter.createdAt = dateFilter;
      }
    }

    // Use aggregation pipeline for efficient deduplication and pagination at database level
    const pipeline: any[] = [
      { $match: filter },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: '$uid',
          doc: { $first: '$$ROOT' }
        }
      },
      {
        $replaceRoot: { newRoot: '$doc' }
      },
      { $sort: { createdAt: -1 } } // Re-sort after grouping to maintain date order
    ];

    // Get total count of unique records for pagination
    const countPipeline = [...pipeline, { $count: 'total' }];
    const countResult = await SurveyRedirectLogs.aggregate(countPipeline);
    const totalUnique = countResult[0]?.total || 0;

    // Add pagination to main pipeline
    pipeline.push(
      { $skip: skip },
      { $limit: limitNum }
    );

    // Execute aggregation
    const paginatedLogs = await SurveyRedirectLogs.aggregate(pipeline);

    // Calculate status counts from all unique records (using aggregation)
    const statusCountPipeline = [
      { $match: filter },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: { uid: '$uid', status: '$status' },
          doc: { $first: '$$ROOT' }
        }
      },
      {
        $group: {
          _id: '$_id.status',
          count: { $sum: 1 }
        }
      }
    ];
    const statusCountResult = await SurveyRedirectLogs.aggregate(statusCountPipeline);
    const uniqueStatusCounts = statusCountResult.reduce((acc, item) => {
      if (item && item._id !== undefined) {
        acc[item._id] = item.count;
      }
      return acc;
    }, {} as Record<number, number>);

    res.json({
      logs: (paginatedLogs || []).map(log => ({
        ...log,
        id: log._id,
        _id: undefined
      })),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: totalUnique,
        pages: Math.max(1, Math.ceil(totalUnique / limitNum))
      },
      statusCounts: uniqueStatusCounts
    });
  } catch (e) {
    console.error('Failed to load redirect logs:', e);
    res.status(500).json({ error: 'Failed to load redirect logs' });
  }
});

// ---------- Analytics & activity ----------
app.get('/api/analytics', requireAdmin, async (_req, res) => {
  try {
    const [allSurveys, users, responses, vendors] = await Promise.all([
      Survey.find(),
      User.find(),
      Response.find(),
      Vendor.find(),
    ]);
    const totalUsers = users.filter((u) => u.role === 'user').length;
    const totalAdmins = users.filter((u) => u.role === 'admin').length;
    const totalPointsDistributed = users.reduce((sum, u) => sum + (u.points || 0), 0);

    const vendorAnalytics: Record<string, { completes: number; terminates: number; quotaFull: number }> =
      {};
    console.log('Total responses found:', responses.length);
    console.log('Total vendors found:', vendors.length);

    for (const v of vendors) {
      const vid = v._id.toString();
      const vr = responses.filter((r) => r.vendorId && r.vendorId.toString() === vid);
      console.log(`Vendor ${v.name} (${vid}): ${vr.length} responses`);

      vendorAnalytics[vid] = {
        completes: vr.filter((r) => r.status === 'complete').length,
        terminates: vr.filter((r) => r.status === 'terminate').length,
        quotaFull: vr.filter((r) => r.status === 'quota_full').length,
      };

      console.log(`Vendor ${v.name} analytics:`, vendorAnalytics[vid]);
    }

    res.json({
      analytics: {
        totalSurveys: allSurveys.length,
        activeSurveys: allSurveys.filter((s) => s.status === 'active').length,
        inactiveSurveys: allSurveys.filter((s) => s.status === 'inactive').length,
        totalUsers,
        totalAdmins,
        totalPointsDistributed,
      },
      vendorAnalytics,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load analytics' });
  }
});

app.get('/api/activity-logs', requireAdmin, async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const logs = await ActivityLog.find().sort({ createdAt: -1 }).limit(limit);
    res.json({ logs: logs.map((l) => l.toJSON()) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to load activity' });
  }
});

app.get('/api/export/responses.csv', requireAdmin, async (_req, res) => {
  try {
    const responses = await Response.find().sort({ createdAt: -1 });
    const headers = ['Response ID', 'Survey ID', 'Vendor ID', 'User ID', 'Status', 'Timestamp'];
    const rows = responses.map((r) => {
      const j = r.toJSON() as unknown as { id: string; surveyId?: string; vendorId?: string; userId?: string; status?: string; timestamp?: string };
      return [
        j.id,
        j.surveyId || '',
        j.vendorId || 'direct',
        j.userId || '',
        j.status || '',
        j.timestamp ? new Date(j.timestamp as string).toISOString() : '',
      ];
    });
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.send(csv);
  } catch (e) {
    console.error(e);
    res.status(500).send('Export failed');
  }
});

// ---------- External Link Pass-Through ----------
app.get('/external/start', async (req, res) => {
  try {
    const { projectId, transactionId, userid } = req.query;

    if (!projectId) {
      return res.status(400).send('Missing projectId parameter');
    }

    if (!transactionId || !userid) {
      return res.status(400).send('Missing transactionId or userid parameters');
    }

    // Find the survey by projectId
    const survey = await Survey.findById(projectId);
    if (!survey) {
      return res.status(404).send('Survey not found');
    }

    if (!survey.isExternal || !survey.link) {
      return res.status(400).send('Survey is not external or has no link configured');
    }

    // Replace placeholders in the external URL
    let finalUrl = survey.link;
    finalUrl = finalUrl.replace('[#transaction_id#]', transactionId as string);
    finalUrl = finalUrl.replace('[#userid#]', userid as string);

    // Immediate redirect to the final URL
    return res.redirect(finalUrl);
  } catch (error) {
    console.error('External pass-through error:', error);
    return res.status(500).send('Internal server error');
  }
});

// ---------- Sub-Admin Management & Dashboard ----------
function computeVendorRedirectMetrics(
  vendors: Array<any>,
  redirectLogs: Array<any>,
  uidToVendorId: Map<string, string>
) {
  const vendorStatsMap = new Map<
    string,
    {
      vendorId: string;
      vendorName: string;
      assignedCount: number;
      totalRedirects: number;
      completes: number;
      terminates: number;
      quotaFull: number;
      securityTerminated: number;
    }
  >();

  for (const v of vendors) {
    const vid = String(v._id || v.id);
    vendorStatsMap.set(vid, {
      vendorId: vid,
      vendorName: v.name || 'Vendor',
      assignedCount: Array.isArray(v.assignedSurveys) ? v.assignedSurveys.length : 0,
      totalRedirects: 0,
      completes: 0,
      terminates: 0,
      quotaFull: 0,
      securityTerminated: 0,
    });
  }

  let totalRedirects = 0;
  let completes = 0;
  let terminates = 0;
  let quotaFull = 0;
  let securityTerminated = 0;

  const enrichedLogs: Array<any> = [];

  for (const log of redirectLogs) {
    const resolvedVid =
      (log.vendorId && String(log.vendorId).trim()) ||
      uidToVendorId.get(String(log.uid || '').trim()) ||
      '';
    const entry = resolvedVid ? vendorStatsMap.get(resolvedVid) : undefined;
    if (!entry) continue;

    const status = Number(log.status);
    totalRedirects += 1;
    entry.totalRedirects += 1;
    if (status === 1) {
      completes += 1;
      entry.completes += 1;
    } else if (status === 2) {
      terminates += 1;
      entry.terminates += 1;
    } else if (status === 3) {
      quotaFull += 1;
      entry.quotaFull += 1;
    } else if (status === 4) {
      securityTerminated += 1;
      entry.securityTerminated += 1;
    }

    enrichedLogs.push({
      id: String(log._id || log.id),
      pid: log.pid,
      uid: log.uid,
      status,
      statusText: log.statusText,
      ipAddress: log.ipAddress,
      userAgent: log.userAgent,
      vendorId: resolvedVid,
      vendorName: entry.vendorName,
      surveyId: log.surveyId || '',
      createdAt: log.createdAt,
    });
  }

  return {
    totals: {
      totalVendors: vendors.length,
      totalAssignedSurveys: vendors.reduce(
        (sum, v) => sum + (Array.isArray(v.assignedSurveys) ? v.assignedSurveys.length : 0),
        0
      ),
      totalRedirects,
      completes,
      terminates,
      quotaFull,
      securityTerminated,
    },
    vendorBreakdown: Array.from(vendorStatsMap.values()),
    logs: enrichedLogs,
  };
}

app.get('/api/sub-admins', requireAdmin, async (_req, res) => {
  try {
    const subAdmins = await User.find({ role: 'subadmin' }).sort({ createdAt: -1 });
    const subAdminIds = subAdmins.map((u) => u._id.toString());

    const vendors = subAdminIds.length
      ? await Vendor.find({ createdBy: { $in: subAdminIds } }).lean()
      : [];
    const vendorIds = vendors.map((v) => String(v._id));
    const vendorObjectIds = vendors.map((v) => v._id);

    const [sessions, logs] = vendorIds.length
      ? await Promise.all([
          SurveySession.find({ vendor_id: { $in: vendorObjectIds } })
            .select('actual_user_id identifier vendor_id')
            .lean(),
          SurveyRedirectLogs.find({
            $or: [{ vendorId: { $in: vendorIds } }],
          })
            .sort({ createdAt: -1 })
            .lean(),
        ])
      : [[], []];

    const uidToVendorId = new Map<string, string>();
    for (const s of sessions as any[]) {
      const vid = String(s.vendor_id || '');
      if (s.actual_user_id) uidToVendorId.set(String(s.actual_user_id), vid);
      if (s.identifier) uidToVendorId.set(String(s.identifier), vid);
    }

    const enriched = subAdmins.map((sa) => {
      const saId = sa._id.toString();
      const saVendors = vendors.filter((v: any) => String(v.createdBy) === saId);
      const metrics = computeVendorRedirectMetrics(saVendors, logs, uidToVendorId);
      return {
        ...sa.toJSON(),
        stats: {
          vendorCount: metrics.totals.totalVendors,
          assignedSurveyCount: metrics.totals.totalAssignedSurveys,
          totalRedirects: metrics.totals.totalRedirects,
          completes: metrics.totals.completes,
          terminates: metrics.totals.terminates,
          quotaFull: metrics.totals.quotaFull,
          securityTerminated: metrics.totals.securityTerminated,
        },
      };
    });

    res.json({ subAdmins: enriched });
  } catch (e) {
    console.error('Failed to load sub-admins:', e);
    res.status(500).json({ error: 'Failed to load sub-admins' });
  }
});

async function handleCreateStaffAccount(
  req: AuthedRequest,
  res: express.Response,
  opts: { role: 'subadmin' | 'panelist'; label: string; responseKey: 'subAdmin' | 'panelist' }
) {
  try {
    const { name, email, password, phone } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      phone?: string;
    };
    if (!name?.trim() || !email?.trim() || !password || password.length < 6) {
      res.status(400).json({ error: 'Name, valid email, and password (min 6 characters) are required' });
      return;
    }

    const em = email.toLowerCase().trim();
    const existing = await User.findOne({ email: em });
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const passwordHash = bcrypt.hashSync(password, 12);
    const created = await User.create({
      name: name.trim(),
      email: em,
      phone: (phone || '').trim(),
      passwordHash,
      role: opts.role,
      isVerified: true,
      onboardingCompleted: true,
      isActive: true,
      createdBy: req.user?._id?.toString() || '',
      memberSince: new Date().toISOString().slice(0, 10),
    });

    await ActivityLog.create({
      message: `${opts.label} created: ${created.name} (${created.email})`,
      type: 'info',
    });

    res.status(201).json({ [opts.responseKey]: created.toJSON() });
  } catch (e) {
    console.error(`Failed to create ${opts.label}:`, e);
    res.status(500).json({ error: `Failed to create ${opts.label}` });
  }
}

async function handleUpdateStaffAccount(
  req: express.Request,
  res: express.Response,
  opts: { role: 'subadmin' | 'panelist'; label: string; responseKey: 'subAdmin' | 'panelist' }
) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ error: `${opts.label} not found` });
      return;
    }
    const { isActive, name, phone, password } = req.body as {
      isActive?: boolean;
      name?: string;
      phone?: string;
      password?: string;
    };

    const user = await User.findOne({ _id: id, role: opts.role });
    if (!user) {
      res.status(404).json({ error: `${opts.label} not found` });
      return;
    }

    if (typeof isActive === 'boolean') user.isActive = isActive;
    if (typeof name === 'string' && name.trim()) user.name = name.trim();
    if (typeof phone === 'string') user.phone = phone.trim();
    if (typeof password === 'string' && password.length >= 6) {
      user.passwordHash = bcrypt.hashSync(password, 12);
    }

    await user.save();
    res.json({ [opts.responseKey]: user.toJSON() });
  } catch (e) {
    console.error(`Failed to update ${opts.label}:`, e);
    res.status(500).json({ error: `Failed to update ${opts.label}` });
  }
}

async function handleDeleteStaffAccount(
  req: express.Request,
  res: express.Response,
  opts: { role: 'subadmin' | 'panelist'; label: string }
) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ error: `${opts.label} not found` });
      return;
    }
    const deleted = await User.findOneAndDelete({ _id: id, role: opts.role });
    if (!deleted) {
      res.status(404).json({ error: `${opts.label} not found` });
      return;
    }
    await ActivityLog.create({
      message: `${opts.label} removed: ${deleted.name} (${deleted.email})`,
      type: 'info',
    });
    res.json({ ok: true });
  } catch (e) {
    console.error(`Failed to delete ${opts.label}:`, e);
    res.status(500).json({ error: `Failed to delete ${opts.label}` });
  }
}

app.post('/api/sub-admins', requireAdmin, (req: AuthedRequest, res) =>
  handleCreateStaffAccount(req, res, { role: 'subadmin', label: 'Sub-Admin', responseKey: 'subAdmin' })
);

app.patch('/api/sub-admins/:id', requireAdmin, (req, res) =>
  handleUpdateStaffAccount(req, res, { role: 'subadmin', label: 'Sub-Admin', responseKey: 'subAdmin' })
);

app.delete('/api/sub-admins/:id', requireAdmin, (req, res) =>
  handleDeleteStaffAccount(req, res, { role: 'subadmin', label: 'Sub-Admin' })
);

function buildPanelistMetrics(
  panelistId: string,
  allPanelistSurveys: any[],
  responses: any[],
  redirectLogs: any[],
  titleMap: Map<string, string>,
  pidMap?: Map<string, string>
) {
  const assignedSurveys = allPanelistSurveys
    .filter((s) => s.status === 'active' && isPanelistAssignedToSurvey(s, panelistId))
    .map((s) => enrichSurveyPayload(s, { pointsReward: 0 }));

  const responseStatusMap: Record<string, { code: number; label: string }> = {
    complete: { code: 1, label: 'Completed' },
    terminate: { code: 2, label: 'Terminated' },
    quota_full: { code: 3, label: 'Quota Full' },
  };

  const userResponses = responses.filter(
    (r) => String(r.panelistId || '') === panelistId || String(r.userId || '') === panelistId
  );
  const userLogs = redirectLogs.filter(
    (l) => String(l.panelistId || '') === panelistId || String(l.uid || '') === panelistId
  );

  const merged: Array<{
    id: string;
    surveyId: string;
    surveyTitle: string;
    pid: string;
    uid: string;
    status: number;
    statusText: string;
    ipAddress: string;
    source: 'response' | 'redirect';
    createdAt: string | Date;
  }> = [];

  for (const log of userLogs) {
    const sid = String(log.surveyId || '');
    const st = Number(log.status);
    merged.push({
      id: `log_${String(log._id || log.id)}`,
      surveyId: sid,
      surveyTitle: (sid && titleMap.get(sid)) || (log.pid ? `Survey (${log.pid})` : 'Survey'),
      pid: String(log.pid || '-'),
      uid: String(log.uid || panelistId || '-'),
      status: st,
      statusText: String(log.statusText || 'Unknown'),
      ipAddress: String(log.ipAddress || '-'),
      source: 'redirect',
      createdAt: log.createdAt,
    });
  }

  for (const resp of userResponses) {
    const mapped = responseStatusMap[String(resp.status || '')] || { code: 2, label: 'Terminated' };
    const sid = String(resp.surveyId || '');
    const respTime = new Date(resp.createdAt || resp.timestamp || Date.now()).getTime();
    const alreadyLogged = merged.some(
      (item) =>
        item.surveyId === sid &&
        item.status === mapped.code &&
        Math.abs(new Date(item.createdAt).getTime() - respTime) < 15000
    );
    if (alreadyLogged) continue;

    merged.push({
      id: `resp_${String(resp._id || resp.id)}`,
      surveyId: sid,
      surveyTitle: (sid && titleMap.get(sid)) || 'Survey',
      pid: (sid && pidMap?.get(sid)) || (sid ? sid.slice(-6) : '-'),
      uid: String(resp.userId || panelistId || '-'),
      status: mapped.code,
      statusText: mapped.label,
      ipAddress: '-',
      source: 'response',
      createdAt: resp.createdAt || resp.timestamp,
    });
  }

  merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const stats = {
    assignedSurveyCount: assignedSurveys.length,
    totalAttempts: merged.length,
    completes: merged.filter((m) => m.status === 1).length,
    terminates: merged.filter((m) => m.status === 2).length,
    quotaFull: merged.filter((m) => m.status === 3).length,
    securityTerminated: merged.filter((m) => m.status === 4).length,
  };

  return { assignedSurveys, records: merged, stats };
}

app.get('/api/panelists', requireAdmin, async (_req, res) => {
  try {
    const [panelists, allSurveys] = await Promise.all([
      User.find({ role: 'panelist' }).sort({ createdAt: -1 }),
      Survey.find().sort({ createdAt: -1 }),
    ]);

    const panelistIds = panelists.map((u) => u._id.toString());
    const [responses, redirectLogs] = panelistIds.length
      ? await Promise.all([
          Response.find({
            $or: [{ panelistId: { $in: panelistIds } }, { userId: { $in: panelistIds } }],
          })
            .sort({ createdAt: -1 })
            .lean(),
          SurveyRedirectLogs.find({
            $or: [{ panelistId: { $in: panelistIds } }, { uid: { $in: panelistIds } }],
          })
            .sort({ createdAt: -1 })
            .lean(),
        ])
      : [[], []];

    const titleMap = new Map<string, string>();
    const pidMap = new Map<string, string>();
    for (const s of allSurveys) {
      const sid = s._id.toString();
      titleMap.set(sid, s.title);
      pidMap.set(sid, extractPidFromSurveyDoc(s, sid));
    }

    const panelistSurveys = allSurveys.filter((s) => s.visibility === 'panelist_only');

    const enriched = panelists.map((p) => {
      const pid = p._id.toString();
      const metrics = buildPanelistMetrics(pid, panelistSurveys, responses, redirectLogs, titleMap, pidMap);
      return {
        ...p.toJSON(),
        stats: metrics.stats,
      };
    });

    res.json({
      panelists: enriched,
      surveys: allSurveys.map((s) => s.toJSON()),
    });
  } catch (e) {
    console.error('Failed to load panelists:', e);
    res.status(500).json({ error: 'Failed to load panelists' });
  }
});

app.post('/api/panelists', requireAdmin, (req: AuthedRequest, res) =>
  handleCreateStaffAccount(req, res, { role: 'panelist', label: 'Panelist', responseKey: 'panelist' })
);

app.patch('/api/panelists/:id', requireAdmin, (req, res) =>
  handleUpdateStaffAccount(req, res, { role: 'panelist', label: 'Panelist', responseKey: 'panelist' })
);

app.delete('/api/panelists/:id', requireAdmin, (req, res) =>
  handleDeleteStaffAccount(req, res, { role: 'panelist', label: 'Panelist' })
);

app.post('/api/panelists/assign-survey', requireAdmin, async (req, res) => {
  try {
    const { surveyId, panelistIds } = req.body as {
      surveyId?: string;
      panelistIds?: string[];
    };
    if (!surveyId || !mongoose.isValidObjectId(surveyId)) {
      res.status(400).json({ error: 'Valid surveyId is required' });
      return;
    }

    const normalizedIds = normalizeStringIds(panelistIds).filter((id) => id !== 'ALL');
    const survey = await Survey.findByIdAndUpdate(
      surveyId,
      {
        visibility: 'panelist_only',
        assignedPanelists: normalizedIds,
        pointsReward: 0,
      },
      { new: true }
    );
    if (!survey) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }

    await ActivityLog.create({
      message: `Survey "${survey.title}" assigned to ${normalizedIds.length > 0 ? `${normalizedIds.length} panelist(s)` : 'all panelists'}`,
      type: 'info',
    });

    res.json({ survey: survey.toJSON() });
  } catch (e) {
    console.error('Failed to assign survey to panelists:', e);
    res.status(500).json({ error: 'Failed to assign survey to panelists' });
  }
});

app.post('/api/panelists/unassign-survey', requireAdmin, async (req, res) => {
  try {
    const { surveyId } = req.body as { surveyId?: string };
    if (!surveyId || !mongoose.isValidObjectId(surveyId)) {
      res.status(400).json({ error: 'Valid surveyId is required' });
      return;
    }
    const survey = await Survey.findByIdAndUpdate(
      surveyId,
      { visibility: 'all', assignedPanelists: [] },
      { new: true }
    );
    if (!survey) {
      res.status(404).json({ error: 'Survey not found' });
      return;
    }
    res.json({ survey: survey.toJSON() });
  } catch (e) {
    console.error('Failed to unassign survey from panelists:', e);
    res.status(500).json({ error: 'Failed to unassign survey from panelists' });
  }
});

app.get('/api/panelist/dashboard', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const role = req.user?.role;
    if (role !== 'panelist' && role !== 'admin') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const targetPanelistId =
      role === 'admin' && req.query.panelistId
        ? String(req.query.panelistId)
        : req.user!._id.toString();

    const [allSurveys, responses, redirectLogs] = await Promise.all([
      Survey.find().sort({ createdAt: -1 }),
      Response.find({
        $or: [{ panelistId: targetPanelistId }, { userId: targetPanelistId }],
      })
        .sort({ createdAt: -1 })
        .lean(),
      SurveyRedirectLogs.find({
        $or: [{ panelistId: targetPanelistId }, { uid: targetPanelistId }],
      })
        .sort({ createdAt: -1 })
        .limit(500)
        .lean(),
    ]);

    const titleMap = new Map<string, string>();
    const pidMap = new Map<string, string>();
    for (const s of allSurveys) {
      const sid = s._id.toString();
      titleMap.set(sid, s.title);
      pidMap.set(sid, extractPidFromSurveyDoc(s, sid));
    }

    const panelistSurveys = allSurveys.filter((s) => s.visibility === 'panelist_only');
    const metrics = buildPanelistMetrics(
      targetPanelistId,
      panelistSurveys,
      responses,
      redirectLogs,
      titleMap,
      pidMap
    );

    res.json({
      surveys: metrics.assignedSurveys,
      stats: metrics.stats,
      records: metrics.records,
    });
  } catch (e) {
    console.error('Failed to load panelist dashboard:', e);
    res.status(500).json({ error: 'Failed to load panelist dashboard' });
  }
});

app.get('/api/sub-admin/dashboard', requireAdminOrSubAdmin, async (req: AuthedRequest, res) => {
  try {
    const [vendors, surveys] = await Promise.all([
      Vendor.find().sort({ createdAt: -1 }),
      Survey.find({ status: 'active', visibility: { $ne: 'panelist_only' } }).sort({ createdAt: -1 }),
    ]);

    const vendorIds = vendors.map((v) => v._id.toString());
    const vendorObjectIds = vendors.map((v) => v._id);

    const [sessions, responses] = vendorIds.length
      ? await Promise.all([
          SurveySession.find({ vendor_id: { $in: vendorObjectIds } })
            .select('actual_user_id identifier vendor_id survey_id vendor_pid')
            .lean(),
          Response.find({ vendorId: { $in: vendorIds } })
            .select('userId vendorId surveyId status createdAt')
            .lean(),
        ])
      : [[], []];

    const uidToVendorId = new Map<string, string>();
    const sessionUids: string[] = [];
    for (const s of sessions as any[]) {
      const vid = String(s.vendor_id || '');
      if (s.actual_user_id) {
        const u = String(s.actual_user_id);
        uidToVendorId.set(u, vid);
        sessionUids.push(u);
      }
      if (s.identifier) {
        const idf = String(s.identifier);
        uidToVendorId.set(idf, vid);
        sessionUids.push(idf);
      }
    }
    for (const r of responses as any[]) {
      if (r.userId && r.vendorId) {
        const u = String(r.userId);
        if (!uidToVendorId.has(u)) {
          uidToVendorId.set(u, String(r.vendorId));
        }
        sessionUids.push(u);
      }
    }

    const logOrConditions: any[] = [];
    if (vendorIds.length > 0) logOrConditions.push({ vendorId: { $in: vendorIds } });
    if (sessionUids.length > 0) logOrConditions.push({ uid: { $in: Array.from(new Set(sessionUids)) } });

    const rawLogs = logOrConditions.length
      ? await SurveyRedirectLogs.find({ $or: logOrConditions })
          .sort({ createdAt: -1 })
          .limit(500)
          .lean()
      : [];

    const metrics = computeVendorRedirectMetrics(vendors, rawLogs, uidToVendorId);

    const surveyTitleMap = new Map<string, string>();
    for (const s of surveys) {
      surveyTitleMap.set(s._id.toString(), s.title);
    }

    const missingSurveyIds = Array.from(
      new Set(
        metrics.logs
          .map((l) => l.surveyId)
          .filter((sid) => sid && !surveyTitleMap.has(sid) && mongoose.isValidObjectId(sid))
      )
    );
    if (missingSurveyIds.length > 0) {
      const extraSurveys = await Survey.find({ _id: { $in: missingSurveyIds } })
        .select('title')
        .lean();
      for (const s of extraSurveys as any[]) {
        surveyTitleMap.set(String(s._id), s.title);
      }
    }

    const logsWithSurvey = metrics.logs.map((l) => ({
      ...l,
      surveyTitle: (l.surveyId && surveyTitleMap.get(l.surveyId)) || '',
    }));

    res.json({
      vendors: vendors.map((v) => v.toJSON()),
      surveys: surveys.map((s) => s.toJSON()),
      stats: metrics.totals,
      vendorBreakdown: metrics.vendorBreakdown,
      logs: logsWithSurvey,
    });
  } catch (e) {
    console.error('Failed to load sub-admin dashboard:', e);
    res.status(500).json({ error: 'Failed to load sub-admin dashboard' });
  }
});

// ---------- Frontend Static Serving (MUST BE LAST) ----------
app.use(express.static('dist'));


app.get('*', (req, res) => {
  res.sendFile(path.resolve('dist/index.html'));
});

const PORT = Number(process.env.PORT) || 10000;
const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error('MONGODB_URI is not set');
  process.exit(1);
}

void connectDb(MONGODB_URI).then(() => {
  console.log("MongoDB connected successfully ✅");
  console.log("Server running...");
  app.listen(PORT, () => {
    console.log(`API listening on port ${PORT}`);
  });
});
