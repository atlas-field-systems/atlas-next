export class GatewayAssets {
  private readonly identities = new Map<string, { assetId: string; description: unknown }>();
  private readonly contacts = new Set<string>();

  entries() { return this.identities.entries(); }
  get(identity: string) { return this.identities.get(identity); }
  inContact(identity: string) { return this.contacts.has(identity); }

  register(identity: string, assetId: string, description: unknown) {
    this.identities.set(identity, { assetId, description });
  }

  forgetDisconnected() {
    for (const identity of this.identities.keys()) {
      if (!this.inContact(identity)) this.identities.delete(identity);
    }
  }

  setContact(identity: string, inContact: boolean) {
    if (inContact) this.contacts.add(identity);
    else this.contacts.delete(identity);
  }
}
