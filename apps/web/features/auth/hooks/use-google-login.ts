"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/query/keys";
import { authApi } from "../api";

export function useGoogleLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (idToken: string) => authApi.loginWithGoogle({ idToken }),
    onSuccess: (result) => {
      if (result.status === "ok") {
        // Same as useLogin: nothing cached for an earlier account may leak into this session.
        queryClient.clear();
        queryClient.invalidateQueries({ queryKey: qk.auth.session() });
      }
    },
  });
}
