# The query's vector by our own bge-m3 (MIT), the int8 form: the same model as OpenRouter's, near enough to search an index made there
# (one thread of a server processor answers in 30 to 100 ms). The files are pinned by commit and hash and stay in the image, so a start needs no network.
FROM node:22-slim
WORKDIR /app
# Later versions of the ONNX library send telemetry to Microsoft: 1.27.0 has none, the variable is for a later one, and the compose gives this
# service no way out to the internet.
ENV NODE_ENV=production PORT=9100 ORT_DISABLE_TELEMETRY=1
# Made here, because --chmod would also set the rights of a folder it creates.
RUN mkdir model
ADD --chmod=444 --checksum=sha256:a206e10e995aa2a833924bcd725ba5dd6c3425cd34bac3cf2b5677cd2a1c51d6 https://huggingface.co/Xenova/bge-m3/resolve/4de13258303883538bd53b696b452bf8099f0858/onnx/model_int8.onnx model/
ADD --chmod=444 --checksum=sha256:6710678b12670bc442b99edc952c4d996ae309a7020c1fa0096dd245c2faf790 https://huggingface.co/Xenova/bge-m3/resolve/4de13258303883538bd53b696b452bf8099f0858/tokenizer.json model/
ADD --chmod=444 --checksum=sha256:7e4c1cc848840aeccdd763458c18dd525eb0f795c992e00ebe9c28554e7db2d4 https://huggingface.co/Xenova/bge-m3/resolve/4de13258303883538bd53b696b452bf8099f0858/tokenizer_config.json model/
COPY package.json package-lock.json ./
# The package carries its CPU library; its install script would only fetch the one for a graphics card.
RUN npm ci --omit=dev --ignore-scripts && rm -rf /root/.npm && find node_modules/onnxruntime-node/bin -mindepth 2 -maxdepth 2 ! -name linux -exec rm -rf {} +
COPY server.mjs ./
USER node
EXPOSE 9100
CMD ["node", "server.mjs"]
