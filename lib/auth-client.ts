"use client";

import { createAuthClient } from "better-auth/react";
import { magicLinkClient } from "better-auth/client/plugins";

// Same origin as the site, so no baseURL is needed.
export const authClient = createAuthClient({ plugins: [magicLinkClient()] });
