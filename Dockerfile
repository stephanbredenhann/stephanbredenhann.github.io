# The .NET image has no Node, so the browser files are built in a stage of their own.

# ---- 1. Browser files --------------------------------------------------------
FROM node:24-slim AS web
WORKDIR /build/src/Site.Web
COPY src/Site.Web/package.json src/Site.Web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src/Site.Web/ ./
# Lands in /build/src/Site.Api/wwwroot, see vite.config.ts.
RUN npm run build

# ---- 2. Server ---------------------------------------------------------------
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS server
WORKDIR /build
COPY Directory.Build.props ./
COPY src/Site.Api/Site.Api.csproj src/Site.Api/
RUN dotnet restore src/Site.Api/Site.Api.csproj
COPY src/Site.Api/ src/Site.Api/
# The star catalogue, shared with the browser.
COPY src/Site.Web/src/sky/data.json src/Site.Web/src/sky/
RUN dotnet publish src/Site.Api/Site.Api.csproj -c Release -o /app --no-restore
# The graphics library ships for every platform; the image only runs on these.
RUN find /app/runtimes -mindepth 1 -maxdepth 1 ! -name linux-x64 ! -name linux-arm64 -exec rm -r {} +

# ---- 3. What runs --------------------------------------------------------------
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=server /app ./
COPY --from=web /build/src/Site.Api/wwwroot ./wwwroot
# Created here so the volume gets the app's ownership on first mount.
RUN mkdir -p /app/uploads && chown $APP_UID:$APP_UID /app/uploads
USER $APP_UID
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "Site.Api.dll"]
