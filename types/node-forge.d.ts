declare module "node-forge" {
  interface KeyPair {
    publicKey: unknown
    privateKey: unknown
  }

  interface ForgeCertificate {
    publicKey: unknown
    serialNumber: string
    validity: {
      notBefore: Date
      notAfter: Date
    }
    setSubject(attrs: Array<{ name?: string; shortName?: string; value: string }>): void
    sign(privateKey: unknown, md: unknown): void
  }

  const forge: {
    pki: {
      rsa: {
        generateKeyPair(bits: number): KeyPair
      }
      createCertificate(): ForgeCertificate
      certificateToPem(cert: ForgeCertificate): string
      privateKeyToPem(key: unknown): string
    }
    md: {
      sha256: {
        create(): unknown
      }
    }
  }

  export default forge
}
