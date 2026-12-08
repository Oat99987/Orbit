/**
 * Analytics has no listeners of its own — it is derived from the statistics
 * collector (`stats` module) and rendered by the dashboard. It still exists
 * as a feature module so the toggle can gate the analytics dashboard pages.
 */
export default {
  key: 'analytics',
  commands: [],
};
