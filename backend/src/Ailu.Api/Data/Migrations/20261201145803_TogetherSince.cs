using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Ailu.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class TogetherSince : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "TogetherKind",
                table: "Couples",
                type: "character varying(10)",
                maxLength: 10,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "TogetherSince",
                table: "Couples",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "TogetherAnsweredAt",
                table: "CoupleMembers",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "TogetherKind",
                table: "CoupleMembers",
                type: "character varying(10)",
                maxLength: 10,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "TogetherSince",
                table: "CoupleMembers",
                type: "date",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "TogetherKind",
                table: "Couples");

            migrationBuilder.DropColumn(
                name: "TogetherSince",
                table: "Couples");

            migrationBuilder.DropColumn(
                name: "TogetherAnsweredAt",
                table: "CoupleMembers");

            migrationBuilder.DropColumn(
                name: "TogetherKind",
                table: "CoupleMembers");

            migrationBuilder.DropColumn(
                name: "TogetherSince",
                table: "CoupleMembers");
        }
    }
}
