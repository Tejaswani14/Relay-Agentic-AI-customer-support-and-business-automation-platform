import type { UserSession } from "./supportService";

/**
 * Typed HTTP authentication client prepared for Milestone 09 backend integration.
 * Uses HttpOnly cookie sessions + X-CSRF-Token without storing tokens in Web Storage.
 */
export class HttpAuthClient {
  private csrfToken: string | null = null;

  async getSession(): Promise<UserSession | null> {
    const res = await fetch("/api/v1/session", {
      method: "GET",
      credentials: "include",
    });
    if (res.status === 401) {
      this.csrfToken = null;
      return null;
    }
    if (!res.ok) {
      throw new Error("Unable to check session.");
    }
    const data = (await res.json()) as UserSession;
    this.csrfToken = data.csrf_token ?? null;
    return data;
  }

  async signIn(email: string, password: string): Promise<UserSession> {
    const res = await fetch("/api/v1/sessions", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const payload = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(payload?.message ?? "Sign in failed.");
    }
    const data = (await res.json()) as UserSession;
    this.csrfToken = data.csrf_token ?? null;
    return data;
  }

  async signOut(): Promise<void> {
    if (!this.csrfToken) {
      const current = await this.getSession();
      this.csrfToken = current?.csrf_token ?? null;
    }
    const res = await fetch("/api/v1/sessions/current", {
      method: "DELETE",
      credentials: "include",
      headers: this.csrfToken ? { "X-CSRF-Token": this.csrfToken } : {},
    });
    this.csrfToken = null;
    if (!res.ok && res.status !== 204 && res.status !== 401) {
      throw new Error("Sign out failed.");
    }
  }
}

export const httpAuthClient = new HttpAuthClient();
