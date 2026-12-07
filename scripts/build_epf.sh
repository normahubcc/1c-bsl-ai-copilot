#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="${ONEC_DOCKER_IMAGE:-copilot-parameters:7437655022f7435c9d49b2691abacdb3}"
VERSION="${ONEC_PLATFORM_VERSION:-8.3.27.1508}"

if [ ! -f "$ROOT_DIR/epf/xml/NormaHubCopilot.xml" ]; then
  echo "Error: $ROOT_DIR/epf/xml/NormaHubCopilot.xml not found" >&2
  exit 1
fi

python3 "$ROOT_DIR/scripts/sync_epf_xml.py"

docker run --rm --entrypoint sh \
  -e LANG=C.UTF-8 -e LC_ALL=C.UTF-8 \
  -v "$ROOT_DIR/epf/xml:/work/xml:ro" \
  -v "$ROOT_DIR/epf:/work/out" \
  "$IMAGE" \
  -c "set -eu; mkdir -p /tmp/ib /tmp/epf; xvfb-run -a /opt/1cv8t/x86_64/$VERSION/1cv8t CREATEINFOBASE 'File=/tmp/ib;' /Out /tmp/create.log; xvfb-run -a /opt/1cv8t/x86_64/$VERSION/1cv8t DESIGNER /F /tmp/ib /LoadExternalDataProcessorOrReportFromFiles /work/xml/NormaHubCopilot.xml /tmp/epf/NormaHubCopilot.epf /DisableStartupDialogs /Out /tmp/epf.log; cp /tmp/epf/NormaHubCopilot.epf /work/out/NormaHubCopilot.epf; chmod 0644 /work/out/NormaHubCopilot.epf"

ls -lh "$ROOT_DIR/epf/NormaHubCopilot.epf"
