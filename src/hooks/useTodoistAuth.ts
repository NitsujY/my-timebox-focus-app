import { useEffect, useState } from "react";
import { handleOAuthCallback } from "../lib/auth";
import { load } from "../lib/storage";

export function useTodoistAuth() {
  const [token, setToken] = useState(() => load("tb_token", ""));
  const [oauthErr, setOauthErr] = useState("");

  useEffect(() => {
    handleOAuthCallback()
      .then((t) => t && setToken(t))
      .catch((e) => setOauthErr(e instanceof Error ? e.message : String(e)));
  }, []);

  useEffect(() => {
    const syncToken = () => setToken(load("tb_token", ""));
    const onTokenEvent = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setToken(typeof detail === "string" ? detail : load("tb_token", ""));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "tb_token") syncToken();
    };
    window.addEventListener("tb-token-change", onTokenEvent);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("tb-token-change", onTokenEvent);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return { token, setToken, oauthErr };
}
