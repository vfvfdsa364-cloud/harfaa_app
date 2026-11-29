declare module "web-push" {
  type Keys = { publicKey: string; privateKey: string };
  type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
  const webpush: {
    generateVAPIDKeys: () => Keys;
    setVapidDetails: (subject: string, publicKey: string, privateKey: string) => void;
    sendNotification: (sub: Sub, payload: string, options?: { TTL?: number; urgency?: string }) => Promise<unknown>;
  };
  export default webpush;
}
