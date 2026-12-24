import { inlineRoutes } from "@/server/routes/iam";

export const { GET, PUT, DELETE } = inlineRoutes("user", "user");
