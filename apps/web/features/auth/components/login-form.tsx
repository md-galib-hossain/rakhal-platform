"use client"; // form state + mutation

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api/errors";
import { Button } from "@rakhal/ui/ui/button";
import { FloatingInput } from "@rakhal/ui/ui/floating-input";
import { useGoogleLogin } from "../hooks/use-google-login";
import { useLogin } from "../hooks/use-login";
import { loginSchema, type LoginInput } from "../schemas";
import type { FarmOption, LoginResponse } from "../types";
import { FarmPicker } from "./farm-picker";
import { GoogleButton } from "./google-button";
import { Spinner } from "@rakhal/ui/ui/spinner";

export function LoginForm() {
  const router = useRouter();
  const login = useLogin();
  const google = useGoogleLogin();
  const t = useTranslations("auth");
  const [farms, setFarms] = useState<FarmOption[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  function goOn(result: LoginResponse) {
    if (result.status === "ok") {
      router.push("/dashboard");
    } else if (result.status === "select-farm") {
      setFarms(result.farms);
    } else if (result.status === "no-farms") {
      router.push("/onboarding");
    }
  }

  async function attempt(signIn: () => Promise<LoginResponse>) {
    setFormError(null);
    try {
      goOn(await signIn());
    } catch (err) {
      if (err instanceof ApiError) {
        // 409 comes only from Google sign-in: the account cannot be linked (ADR-011).
        setFormError(err.status === 409 ? t("google.linkRefused") : err.message);
      } else {
        setFormError(t("login.genericError"));
      }
    }
  }

  const onSubmit = (values: LoginInput) => attempt(() => login.mutateAsync(values));
  const onGoogle = (idToken: string) => attempt(() => google.mutateAsync(idToken));

  if (farms) {
    return <FarmPicker farms={farms} onBack={() => setFarms(null)} />;
  }

  return (
    <form method="post" onSubmit={form.handleSubmit(onSubmit)} className="flex w-full flex-col items-center gap-[60px]" noValidate>
      <div className="flex flex-col items-center gap-3 text-center">
        <h1 className="text-[28px] font-bold leading-[1.4] text-foreground">{t("login.title")}</h1>
        <p className="text-base text-muted-foreground">
          {t("login.noAccount")}{" "}
          <Link href="/register" className="font-bold text-primary-hover hover:underline">
            {t("login.createAccount")}
          </Link>
        </p>
      </div>

      <div className="flex w-full flex-col gap-6">
        {formError ? (
          <p role="alert" className="rounded-md bg-destructive-tint px-3 py-2 text-sm text-destructive">
            {formError}
          </p>
        ) : null}

        <div className="flex flex-col items-end gap-2">
          <div className="flex w-full flex-col gap-6">
            <FloatingInput
              id="email"
              type="email"
              label={t("login.email")}
              autoComplete="email"
              error={form.formState.errors.email?.message}
              {...form.register("email")}
            />
            <FloatingInput
              id="password"
              type="password"
              label={t("login.password")}
              autoComplete="current-password"
              error={form.formState.errors.password?.message}
              {...form.register("password")}
            />
          </div>
          <Link href="/forgot-password" className="p-1 text-sm font-medium text-primary-hover hover:underline">
            {t("login.forgotPassword")}
          </Link>
        </div>

        <Button type="submit" disabled={login.isPending || google.isPending} className="h-[52px] w-full rounded-xl">
          {login.isPending ? <Spinner /> : null}
          {t("login.submit")}
        </Button>

        <GoogleButton onCredential={onGoogle} />
      </div>
    </form>
  );
}
