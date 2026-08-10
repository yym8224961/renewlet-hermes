import { apiFetch } from "@/lib/api-client";
import {
  hermesTokenCreateRequestSchema,
  hermesTokenCreateResponseSchema,
  hermesTokenDeleteResponseSchema,
  hermesTokensListResponseSchema,
  type HermesToken,
} from "@/lib/api/schemas/hermes";

/**
 * Hermes 专用 token 管理服务。
 *
 * plainToken 只存在于 create 响应；列表服务只返回 prefix/hash 派生元信息，不能在前端尝试恢复明文。
 */
export const publicApiService = {
  async listTokens(): Promise<HermesToken[]> {
    const data = await apiFetch("/api/app/hermes-tokens", hermesTokensListResponseSchema);
    return data.tokens;
  },

  async createToken(body: { name: string }) {
    return await apiFetch("/api/app/hermes-tokens", hermesTokenCreateResponseSchema, {
      method: "POST",
      body: JSON.stringify(hermesTokenCreateRequestSchema.parse(body)),
    });
  },

  async deleteToken(id: string): Promise<void> {
    await apiFetch(`/api/app/hermes-tokens/${encodeURIComponent(id)}`, hermesTokenDeleteResponseSchema, { method: "DELETE" });
  },
};
