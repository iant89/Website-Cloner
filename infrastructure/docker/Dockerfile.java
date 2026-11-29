# Website Closer Java API (spec §67) — Java 25, multi-stage Maven build.
FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -q -B dependency:go-offline
COPY src ./src
RUN mvn -q -B -DskipTests package

FROM eclipse-temurin:25-jre
RUN useradd -r -u 10001 websitecloser
WORKDIR /app
COPY --from=build /src/target/*.jar app.jar
RUN chown -R websitecloser /app
USER websitecloser
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app/app.jar"]
