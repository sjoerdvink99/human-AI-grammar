export const CLUSTER_COLORS = ['#e4572e', '#29a3a3', '#7c5cff', '#f3a712', '#3b8ea5', '#d1495b'];
export const clusterColor = (c: number) => CLUSTER_COLORS[c % CLUSTER_COLORS.length];
