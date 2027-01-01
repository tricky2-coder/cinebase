FROM golang:1.22-alpine AS builder
WORKDIR /src
COPY go.mod ./
COPY *.go ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/sidecar .

FROM alpine:3.20
RUN apk --no-cache add ca-certificates && adduser -D -H -u 10001 sidecar
USER sidecar
COPY --from=builder /out/sidecar /usr/local/bin/sidecar
ENV PORT=8080
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/sidecar"]
