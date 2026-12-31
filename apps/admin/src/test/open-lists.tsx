import { useCoachesList, useDashboardData, useUsersPageData } from "@app/lib/hooks";

export const OpenLists = () => {
  useUsersPageData();
  useCoachesList();
  useDashboardData();

  return null;
};
