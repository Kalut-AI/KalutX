class Kalutx < Formula
  desc "Run policy-governed, multi-agent code reviews with Codex"
  homepage "https://github.com/Kalut-AI/KalutX"
  url "https://github.com/Kalut-AI/KalutX/releases/download/v1.0.3/kalutx-1.0.3.tgz"
  sha256 "92f5a5fa66e126838b6d8edacab5a33ca163a366ab5573a976b560e1323aead7"
  license "Apache-2.0"

  depends_on "node"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink libexec/"bin/kalutx"
  end

  test do
    assert_match "KalutX #{version}", shell_output("#{bin}/kalutx review-mr --help")
    assert_match "codex-cli", shell_output("#{bin}/kalutx --version")
  end
end
