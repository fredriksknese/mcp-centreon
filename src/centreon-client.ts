export interface CentreonConfig {
  host: string;
  username: string;
  password: string;
  allowSelfSigned: boolean;
}

export class CentreonClient {
  private baseUrl: string;
  private token: string | null = null;
  private tokenExpiry: number = 0;

  constructor(private config: CentreonConfig) {
    this.baseUrl = `https://${config.host}/centreon/api/latest`;

    if (config.allowSelfSigned) {
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    }
  }

  private async authenticate(): Promise<void> {
    const now = Date.now();
    // Re-authenticate if token is missing or within 60 seconds of expiry
    if (this.token && now < this.tokenExpiry - 60_000) {
      return;
    }

    const url = `https://${this.config.host}/centreon/api/latest/authentication/providers/configurations/local`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        login: this.config.username,
        password: this.config.password,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `Centreon authentication failed (${response.status}): ${errorText}`,
      );
    }

    const data = (await response.json()) as {
      security?: { token?: string };
    };

    if (!data.security?.token) {
      throw new Error(
        "Centreon authentication failed: no token in response",
      );
    }

    this.token = data.security.token;
    // Tokens are typically valid for 1 hour; refresh after 50 minutes
    this.tokenExpiry = now + 50 * 60 * 1000;
  }

  private async request(
    method: string,
    path: string,
    body?: unknown,
    params?: Record<string, string>,
  ): Promise<unknown> {
    await this.authenticate();

    const url = new URL(`${this.baseUrl}/${path}`);
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
      }
    }

    const options: RequestInit = {
      method,
      headers: {
        "X-AUTH-TOKEN": this.token!,
        "Content-Type": "application/json",
      },
    };

    if (body && (method === "POST" || method === "PUT" || method === "PATCH")) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url.toString(), options);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `Centreon API error (${response.status}): ${errorText}`,
      );
    }

    if (response.status === 204) {
      return null;
    }

    const contentType = response.headers.get("content-type");
    if (contentType?.includes("application/json")) {
      return response.json();
    }
    return response.text();
  }

  async get(path: string, params?: Record<string, string>): Promise<unknown> {
    return this.request("GET", path, undefined, params);
  }

  async post(
    path: string,
    body: unknown,
    params?: Record<string, string>,
  ): Promise<unknown> {
    return this.request("POST", path, body, params);
  }

  async put(
    path: string,
    body: unknown,
    params?: Record<string, string>,
  ): Promise<unknown> {
    return this.request("PUT", path, body, params);
  }

  async patch(
    path: string,
    body: unknown,
    params?: Record<string, string>,
  ): Promise<unknown> {
    return this.request("PATCH", path, body, params);
  }

  async delete(path: string): Promise<unknown> {
    return this.request("DELETE", path);
  }
}
