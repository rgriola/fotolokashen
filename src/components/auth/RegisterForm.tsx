"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { toast } from "sonner";
import { TOAST } from "@/lib/constants/messages";
import { ArrowLeft, CheckCircle, Eye, EyeOff } from "lucide-react";
import { SignupChallenge } from "./SignupChallenge";

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email address"),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Username must be at least 3 characters")
    .max(30, "Username must be 30 characters or less")
    .regex(
      /^[a-zA-Z0-9_-]+$/,
      "Username can only contain letters, numbers, underscores, and hyphens",
    ),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter")
    .regex(/[0-9]/, "Password must contain at least one number"),
  ageConfirmed: z.literal(true, {
    error: "You must confirm that you are at least 18 years old",
  }),
});

type RegisterFormData = z.infer<typeof registerSchema>;

interface RegisterFormProps {
  returnUrl?: string;
  message?: string;
}

interface RegisterApiResult {
  error?: string;
  code?: string;
  verificationEmailSent?: boolean;
}

export function RegisterForm({ returnUrl, message }: RegisterFormProps) {
  const searchParams = useSearchParams();
  const isIOS = searchParams.get("source") === "ios";
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [challengeKey, setChallengeKey] = useState(0);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [iosRedirectMessage, setIosRedirectMessage] = useState<string | null>(
    null,
  );
  const [iosRedirectUrl, setIosRedirectUrl] = useState<string | null>(null);
  const [registrationComplete, setRegistrationComplete] = useState(false);
  const [verificationEmailSent, setVerificationEmailSent] = useState(false);
  const [resendRequested, setResendRequested] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");

  useEffect(() => {
    if (!iosRedirectUrl) return;
    const timer = setTimeout(() => {
      window.location.href = iosRedirectUrl;
    }, 1500);
    return () => clearTimeout(timer);
  }, [iosRedirectUrl]);

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
    setValue,
    setError,
    setFocus,
    clearErrors,
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
  });

  const handleChallengeToken = useCallback((token: string | null) => {
    setChallengeToken(token);
    if (token) setChallengeError(null);
  }, []);

  const onSubmit = async (data: RegisterFormData) => {
    if (!challengeToken) {
      setChallengeError(
        "Complete the security check before creating an account.",
      );
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, turnstileToken: challengeToken }),
      });
      const result: RegisterApiResult = await response.json();
      if (!response.ok) {
        if (isIOS && result.code === "EMAIL_EXISTS") {
          setIosRedirectMessage(
            "You already have an account. Redirecting to login...",
          );
          setIosRedirectUrl(
            "fotolokashen://auth-redirect?action=login&reason=account_exists",
          );
          return;
        }

        const field =
          result.code === "USERNAME_TAKEN" || result.code === "INVALID_USERNAME"
            ? "username"
            : result.code === "EMAIL_EXISTS"
              ? "email"
              : null;
        if (field) {
          setError(field, {
            type: "server",
            message: result.error || TOAST.AUTH.REGISTER_FAILED,
          });
          setFocus(field);
        }
        toast.error(result.error || TOAST.AUTH.REGISTER_FAILED);
        return;
      }

      setSubmittedEmail(data.email);
      setVerificationEmailSent(result.verificationEmailSent === true);
      if (isIOS && result.verificationEmailSent) {
        setIosRedirectMessage("Account created! Check your email to verify.");
        setIosRedirectUrl("fotolokashen://await-verification");
      } else {
        setRegistrationComplete(true);
      }
    } catch (error) {
      console.error("Registration error:", error);
      toast.error(TOAST.GENERIC.UNEXPECTED);
    } finally {
      setChallengeToken(null);
      setChallengeKey((value) => value + 1);
      setIsLoading(false);
    }
  };

  const resendVerification = async () => {
    setIsResending(true);
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: submittedEmail,
          ...(isIOS ? { platform: "ios" } : {}),
        }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        toast.error(result.error || TOAST.AUTH.VERIFICATION_FAILED);
        return;
      }
      setResendRequested(true);
      toast.success("If the account needs verification, a link has been sent.");
    } catch (error) {
      console.error("Verification resend error:", error);
      toast.error(TOAST.AUTH.VERIFICATION_FAILED);
    } finally {
      setIsResending(false);
    }
  };

  if (iosRedirectMessage) {
    return (
      <Card className="w-full">
        <CardHeader className="space-y-1 text-center">
          <CardTitle>{iosRedirectMessage}</CardTitle>
        </CardHeader>
      </Card>
    );
  }

  if (registrationComplete) {
    return (
      <Card className="w-full">
        <CardHeader className="space-y-1 text-center">
          <CheckCircle className="mx-auto h-12 w-12 text-success" />
          <CardTitle>Check Your Email</CardTitle>
          <CardDescription>
            {resendRequested
              ? "If your account needs verification, a link has been requested for"
              : verificationEmailSent
                ? "A verification email was requested for"
                : "We couldn't send a verification email to"}{" "}
            <strong>{submittedEmail}</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {verificationEmailSent || resendRequested
              ? "Check your inbox and spam folder. The link expires after 30 minutes."
              : "Your account was created. Please try sending the verification email again."}
          </p>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={resendVerification}
            disabled={isResending}
          >
            {isResending ? "Sending..." : "Resend verification email"}
          </Button>
          {isIOS && (
            <a
              href="fotolokashen://await-verification"
              className="block text-center text-sm text-primary underline"
            >
              Return to the app
            </a>
          )}
        </CardContent>
        {!isIOS && (
          <CardFooter>
            <Link
              href={
                returnUrl
                  ? `/login?returnUrl=${encodeURIComponent(returnUrl)}&message=${encodeURIComponent(message || "")}`
                  : "/login"
              }
              className="w-full"
            >
              <Button variant="outline" className="w-full">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Go to Login
              </Button>
            </Link>
          </CardFooter>
        )}
      </Card>
    );
  }

  return (
    <Card className="w-full">
      <CardHeader className="space-y-1">
        <CardTitle>Create Account</CardTitle>
        {message === "location" && (
          <CardDescription>
            To view this location, create an account or{" "}
            <Link
              href={`/login${returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : ""}`}
              className="text-primary underline"
            >
              log in
            </Link>
            .
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        <form
          method="post"
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-4"
        >
          <div className="space-y-1">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? "email-error" : undefined}
              {...register("email", { onChange: () => clearErrors("email") })}
              disabled={isLoading}
            />
            {errors.email && (
              <p id="email-error" className="text-sm text-destructive">
                {errors.email.message}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              autoComplete="username"
              placeholder="johndoe"
              aria-invalid={!!errors.username}
              aria-describedby={errors.username ? "username-error" : undefined}
              {...register("username", {
                onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                  setValue(
                    "username",
                    event.target.value.toLowerCase().replace(/\s+$/, ""),
                  );
                  clearErrors("username");
                },
              })}
              disabled={isLoading}
            />
            {errors.username && (
              <p id="username-error" className="text-sm text-destructive">
                {errors.username.message}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                aria-invalid={!!errors.password}
                aria-describedby="password-help"
                className="pr-10"
                {...register("password")}
                disabled={isLoading}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((value) => !value)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            <p id="password-help" className="text-sm text-muted-foreground">
              Use at least 8 characters, including uppercase, lowercase, and a
              number.
            </p>
            {errors.password && (
              <p role="alert" className="text-sm text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Controller
                name="ageConfirmed"
                control={control}
                render={({ field }) => (
                  <Checkbox
                    id="ageConfirmed"
                    variant="confirmation"
                    checked={field.value === true}
                    onCheckedChange={(checked) =>
                      field.onChange(checked === true)
                    }
                    onBlur={field.onBlur}
                    ref={field.ref}
                    disabled={isLoading}
                    aria-invalid={!!errors.ageConfirmed}
                    aria-describedby={
                      errors.ageConfirmed ? "age-error" : undefined
                    }
                  />
                )}
              />
              <Label htmlFor="ageConfirmed">
                I confirm that I am at least 18 years old.
              </Label>
            </div>
            {errors.ageConfirmed && (
              <p id="age-error" className="text-sm text-destructive">
                {errors.ageConfirmed.message}
              </p>
            )}
          </div>
          <SignupChallenge
            resetKey={challengeKey}
            onToken={handleChallengeToken}
          />
          {challengeError && (
            <p role="alert" className="text-sm text-destructive">
              {challengeError}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={isLoading}>
            {isLoading ? "Setting You Up..." : "Create Account"}
          </Button>
        </form>
      </CardContent>
      <CardFooter>
        <p className="text-sm text-muted-foreground">
          Have an account?{" "}
          {isIOS ? (
            // Closes the app's sign-in sheet; a web /login would strand the user in the web app
            <a href="fotolokashen://login" className="text-primary underline">
              Log in
            </a>
          ) : (
            <Link href="/login" className="text-primary underline">
              Log in
            </Link>
          )}
        </p>
      </CardFooter>
    </Card>
  );
}
