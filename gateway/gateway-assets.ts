import type { AssetRegistration } from '@atlas/protocol';

export type AssetBinding = AssetRegistration & { assetId: string };

export class GatewayAssets {
  private readonly identities = new Map<string, AssetBinding>();
  private readonly contacts = new Set<string>();

  entries() { return this.identities.entries(); }
  get(identity: string) { return this.identities.get(identity); }
  inContact(identity: string) { return this.contacts.has(identity); }

  set(identity: string, binding: AssetBinding) {
    this.identities.set(identity, binding);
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
