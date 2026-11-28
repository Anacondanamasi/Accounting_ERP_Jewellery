import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import {
  login,
  logout,
  me,
  refreshToken,
  register,
  resendVerification,
  verifyEmail,
  verifyMfa,
} from "../controllers/auth/identityController";
import {
  forgotPassword,
  resetPassword,
} from "../controllers/auth/authController";
import { authMiddleware } from "../middleware/authMiddleware";

const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler =>
  (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);

export const authRoutes = Router();

authRoutes.post("/register", asyncHandler(register));
authRoutes.post("/verify-email", asyncHandler(verifyEmail));
authRoutes.get("/verify-email", asyncHandler(verifyEmail));
authRoutes.post("/resend-verification", asyncHandler(resendVerification));
authRoutes.post("/login", asyncHandler(login));
authRoutes.post("/mfa/verify", asyncHandler(verifyMfa));
authRoutes.post("/refresh", asyncHandler(refreshToken));
authRoutes.post("/logout", asyncHandler(logout));
authRoutes.post("/forgot-password", asyncHandler(forgotPassword));
authRoutes.post("/reset-password", asyncHandler(resetPassword));
authRoutes.get("/me", authMiddleware, asyncHandler(me));
