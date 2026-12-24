import { policiesRoutes } from "@/server/routes/iam";

export const { GET, POST, DELETE } = policiesRoutes("group", "group");
