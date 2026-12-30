type LogoutWalletProps = {
  disabled: boolean;
  logout: () => Promise<void>;
};

export function LogoutWallet({ disabled, logout }: LogoutWalletProps) {
  return (
    <button className="text logout" disabled={disabled} onClick={() => void logout()}>
      Log out
    </button>
  );
}
